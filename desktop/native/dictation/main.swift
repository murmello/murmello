import AVFoundation
import Foundation
import Speech

let wireFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!

let output = FileHandle.standardOutput
let outputLock = NSLock()

func say(_ event: [String: Any]) {
  guard var line = try? JSONSerialization.data(withJSONObject: event, options: [.withoutEscapingSlashes]) else { return }
  line.append(0x0A)
  outputLock.lock()
  defer { outputLock.unlock() }
  do { try output.write(contentsOf: line) } catch { exit(0) }
}

func fail(_ code: String, _ message: String = "") -> Never {
  say(message.isEmpty ? ["type": "failed", "code": code] : ["type": "failed", "code": code, "message": message])
  exit(1)
}

struct Options {
  var file: String?
  var pace = false
  var locale: String?

  init(_ arguments: [String]) {
    var rest = arguments.dropFirst()
    while let argument = rest.popFirst() {
      switch argument {
      case "--file": file = rest.popFirst()
      case "--pace": pace = true
      case "--locale": locale = rest.popFirst()
      default: break
      }
    }
  }
}

func candidates(_ asked: String?) -> [Locale] {
  var all = asked.map { [Locale(identifier: $0)] } ?? []
  all.append(Locale.current)
  all.append(contentsOf: Locale.preferredLanguages.map(Locale.init(identifier:)))
  all.append(Locale(identifier: "en-US"))
  return all
}

@available(macOS 26, *)
struct Recognizer {
  let module: any SpeechModule
  let locale: Locale
  let results: AsyncThrowingStream<(text: String, range: CMTimeRange, final: Bool), Error>
}

@available(macOS 26, *)
func recognizer(for locales: [Locale]) async -> Recognizer? {
  if SpeechTranscriber.isAvailable {
    for wanted in locales {
      guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) else { continue }
      let transcriber = SpeechTranscriber(
        locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults],
        attributeOptions: [])
      return Recognizer(
        module: transcriber, locale: locale,
        results: plain(transcriber.results) { ($0.text, $0.range, $0.isFinal) })
    }
  }
  for wanted in locales {
    guard let locale = await DictationTranscriber.supportedLocale(equivalentTo: wanted) else { continue }
    let transcriber = DictationTranscriber(
      locale: locale, contentHints: [], transcriptionOptions: [.punctuation],
      reportingOptions: [.volatileResults, .frequentFinalization], attributeOptions: [])
    return Recognizer(
      module: transcriber, locale: locale,
      results: plain(transcriber.results) { ($0.text, $0.range, $0.isFinal) })
  }
  return nil
}

@available(macOS 26, *)
func plain<Results: AsyncSequence & Sendable>(
  _ results: Results, _ read: @escaping @Sendable (Results.Element) -> (AttributedString, CMTimeRange, Bool)
) -> AsyncThrowingStream<(text: String, range: CMTimeRange, final: Bool), Error> {
  AsyncThrowingStream { continuation in
    let reading = Task {
      do {
        for try await result in results {
          let (text, range, final) = read(result)
          continuation.yield((String(text.characters), range, final))
        }
        continuation.finish()
      } catch {
        continuation.finish(throwing: error)
      }
    }
    continuation.onTermination = { _ in reading.cancel() }
  }
}

final class Converter {
  private let converter: AVAudioConverter?
  private let target: AVAudioFormat

  init(from source: AVAudioFormat, to target: AVAudioFormat) {
    self.target = target
    converter = source == target ? nil : AVAudioConverter(from: source, to: target)
    converter?.primeMethod = .none
  }

  func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    guard let converter else { return buffer }
    let ratio = target.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 16
    guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return nil }
    var given = false
    var problem: NSError?
    converter.convert(to: converted, error: &problem) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return buffer
    }
    return problem == nil && converted.frameLength > 0 ? converted : nil
  }
}

func wireBuffer(_ bytes: Data) -> AVAudioPCMBuffer? {
  let frames = AVAudioFrameCount(bytes.count / 2)
  guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: wireFormat, frameCapacity: frames) else { return nil }
  buffer.frameLength = frames
  bytes.withUnsafeBytes { source in
    buffer.int16ChannelData![0].update(from: source.bindMemory(to: Int16.self).baseAddress!, count: Int(frames))
  }
  return buffer
}

func soundFromInput() -> AsyncStream<Data> {
  AsyncStream { continuation in
    let reading = Thread {
      var odd = Data()
      while true {
        let piece = FileHandle.standardInput.availableData
        if piece.isEmpty { break }
        var whole = odd + piece
        odd = whole.count % 2 == 1 ? whole.suffix(1) : Data()
        if !odd.isEmpty { whole.removeLast() }
        if !whole.isEmpty { continuation.yield(whole) }
      }
      continuation.finish()
    }
    reading.stackSize = 1 << 20
    reading.start()
  }
}

func soundFromFile(_ path: String, paced: Bool) -> AsyncStream<Data> {
  AsyncStream { continuation in
    Task.detached {
      defer { continuation.finish() }
      guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: path)),
        let whole = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
        (try? file.read(into: whole)) != nil,
        let wire = Converter(from: file.processingFormat, to: wireFormat).convert(whole)
      else { fail("failed", "The sound file could not be read.") }
      let samples = Data(bytes: wire.int16ChannelData![0], count: Int(wire.frameLength) * 2)
      let piece = Int(wireFormat.sampleRate / 10) * 2
      var at = 0
      while at < samples.count {
        continuation.yield(samples.subdata(in: at..<min(at + piece, samples.count)))
        at += piece
        if paced { try? await Task.sleep(for: .milliseconds(100)) }
      }
    }
  }
}

@available(macOS 26, *)
func dictate(_ options: Options) async {
  guard let recognizer = await recognizer(for: candidates(options.locale)) else { fail("unsupported_language") }
  let modules = [recognizer.module]

  if await AssetInventory.status(forModules: modules) == .unsupported { fail("unsupported_language") }
  do {
    if let request = try await AssetInventory.assetInstallationRequest(supporting: modules) {
      say(["type": "preparing", "progress": 0])
      let watching = request.progress.observe(\.fractionCompleted) { progress, _ in
        say(["type": "preparing", "progress": progress.fractionCompleted])
      }
      defer { watching.invalidate() }
      try await request.downloadAndInstall()
    }
  } catch {
    fail("failed", "The speech model could not be fetched: \(error.localizedDescription)")
  }

  guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: modules) else {
    fail("failed", "The recognizer names no sound it can read.")
  }
  let analyzer = SpeechAnalyzer(modules: modules)
  let (inputs, feed) = AsyncStream<AnalyzerInput>.makeStream()
  let converter = Converter(from: wireFormat, to: format)
  let sound = options.file.map { soundFromFile($0, paced: options.pace) } ?? soundFromInput()

  let reading = Task {
    var unsettled: [(range: CMTimeRange, text: String)] = []
    var told = ""
    do {
      for try await result in recognizer.results {
        unsettled.removeAll { $0.range.start >= result.range.start }
        if result.final {
          unsettled.removeAll { $0.range.start < result.range.end }
        } else {
          unsettled.append((result.range, result.text))
        }
        let settled = result.final ? result.text : ""
        let now = unsettled.map(\.text).joined()
        if settled.isEmpty && now == told { continue }
        told = now
        say(["type": "heard", "settled": settled, "unsettled": now])
      }
    } catch {
      fail("failed", error.localizedDescription)
    }
  }

  do {
    try await analyzer.prepareToAnalyze(in: format)
    try await analyzer.start(inputSequence: inputs)
    say(["type": "ready", "locale": recognizer.locale.identifier(.bcp47)])
    for await piece in sound {
      if let buffer = wireBuffer(piece), let converted = converter.convert(buffer) {
        feed.yield(AnalyzerInput(buffer: converted))
      }
    }
    feed.finish()
    try await analyzer.finalizeAndFinishThroughEndOfInput()
  } catch {
    fail("failed", error.localizedDescription)
  }
  await reading.value
  say(["type": "done"])
}

signal(SIGPIPE, SIG_IGN)

if #available(macOS 26, *) {
  await dictate(Options(CommandLine.arguments))
} else {
  fail("unsupported_system")
}
