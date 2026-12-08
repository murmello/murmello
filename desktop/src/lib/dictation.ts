import type { DictationEvent } from '../../shell/bridge.ts';
import { shell } from './shell.ts';

/** Listening for dictation: the microphone's sound, taken here and handed to the shell, whose helper hears the words
 *  in it with the speech recognizer macOS has on the computer (`shell/dictation.ts`). Nothing of the sound is kept,
 *  and none of it leaves the computer. One at a time: starting again ends the one before. */

/** How many bands of the voice's sound are told, for the bars drawn while listening. */
export const BARS = 4;
/** How long nothing may be heard, no sound and no word, before listening stops by itself. */
const QUIET = 8000;
/** How long the microphone is still heard after it is told to stop, so the end of the last word is in. */
const TAIL = 140;
/** How long the words still unsettled may take to settle once the sound has ended. */
const SETTLE_WITHIN = 2000;

/** The sound the recognizer is given: 16,000 samples a second. The page's audio turns the microphone's into it. */
const RATE = 16_000;
/** The voice's bands as stretches of the analyser's 128 bins, 62.5 Hz each: 125 Hz to 4 kHz, each band about twice as
 *  wide as the one below, as the ear hears pitch. */
const BANDS = [
  [2, 6],
  [6, 16],
  [16, 36],
  [36, 64],
] as const;
/** A band's loudness is a byte, 0 at -100 dB and 255 at -30 dB. Under `HUSH` (-75 dB) it is the room, not a voice; a
 *  bar is full at the loudest its band has lately been, and never for less than `SPOKEN` (-59 dB). A voice is fainter
 *  the higher the band, so each band is lifted by its `TILT` and the four bars move alike. */
const HUSH = 90;
const SPOKEN = 150;
const TILT = [0, 6, 18, 29] as const;

/** Why there is no dictation: no app around the page (`no_shell`), an app or a computer without it (`unsupported`),
 *  the microphone not allowed (`microphone`), a macOS before 26 (`unsupported_system`), a language the system does
 *  not recognize (`unsupported_language`), ended by another one starting (`ended`), or the recognizer failing. */
export type DictationProblem =
  | 'no_shell'
  | 'unsupported'
  | 'microphone'
  | 'unsupported_system'
  | 'unsupported_language'
  | 'ended'
  | 'failed';

/** What listening tells. */
export interface Hearing {
  /** Words: `settled` will not change again and are added to what was said (empty when none settled); `unsettled`
   *  is every word heard after them, as the recognizer has it now. */
  heard(settled: string, unsettled: string): void;
  /** The voice's sound as it is drawn, each frame: how loud each band is and all of them together, 0 to 1. */
  level(bands: readonly number[], overall: number): void;
  /** The system is fetching its speech model, the first time a language is used. */
  preparing(): void;
  /** Nothing was heard for a long while: the listener is expected to finish. */
  quiet(): void;
  /** It is over, every word settled, or it stopped for a problem. Nothing is told after it. */
  ended(problem: DictationProblem | null): void;
}

export interface Listening {
  /** Stops hearing the microphone. The words still unsettled settle, then `ended` is told. */
  finish(): void;
  /** Ends at once. Nothing more is told, not `ended` either. */
  cancel(): void;
}

/** The one listening now, and the call that ends it for another to start. */
let current: { listening: Listening; replace(): void } | null = null;

/** Starts listening, or says why not. The person is asked to allow the microphone the first time. */
export async function listen(to: Hearing): Promise<Listening | DictationProblem> {
  const bridge = shell()?.dictation;
  if (!bridge) return 'no_shell';
  current?.replace();
  // What the helper says is kept from the moment it starts, since it may say it cannot listen before the microphone
  // is open, and heard once everything below is in place.
  const early: DictationEvent[] = [];
  let hear: (event: DictationEvent) => void = (event) => {
    early.push(event);
  };
  const unhear = bridge.onEvent((event) => hear(event));
  const started = await bridge.start();
  if ('failed' in started) {
    unhear();
    return started.failed === 'microphone_denied'
      ? 'microphone'
      : started.failed === 'dictation_ended'
        ? 'ended'
        : 'unsupported';
  }
  const session = started.done;

  let stream: MediaStream;
  let context: AudioContext | undefined;
  let capture: AudioWorkletNode;
  try {
    // The microphone as it is: the recognizer is made for a plain voice, and the system's echo cancelling would
    // quieten whatever else the computer is playing.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    unhear();
    bridge.cancel(session);
    return 'microphone';
  }
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
    if (context?.state !== 'closed') void context?.close();
  };
  try {
    context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    await context.audioWorklet.addModule(new URL('dictation-capture.js', document.baseURI));
    capture = new AudioWorkletNode(context, 'dictation-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
  } catch {
    unhear();
    release();
    bridge.cancel(session);
    return 'failed';
  }
  // The helper said it cannot listen while the microphone opened: there is nothing to begin.
  const refused = early.find((event) => event.session === session && event.type === 'failed');
  if (refused?.type === 'failed') {
    unhear();
    release();
    bridge.cancel(session);
    return refused.code;
  }
  const sound = context;
  const microphone = sound.createMediaStreamSource(stream);
  const analyser = sound.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.7;
  microphone.connect(capture);
  microphone.connect(analyser);

  let state: 'listening' | 'finishing' | 'closed' | 'over' = 'listening';
  let frame = 0;
  let settling = 0;
  let lastHeard = performance.now();
  let lastWords = '';
  let fetching = false;
  /** The room's own sound, followed slowly, so a fan is not taken for a voice. */
  let room = Number.POSITIVE_INFINITY;

  const end = (problem: DictationProblem | null) => {
    if (state === 'over') return;
    state = 'over';
    cancelAnimationFrame(frame);
    window.clearTimeout(settling);
    unhear();
    release();
    if (current?.listening === listening) current = null;
    to.ended(problem);
  };

  const heard = (event: DictationEvent) => {
    if (event.session !== session || state === 'over') return;
    if (event.type === 'preparing') {
      if (!fetching) to.preparing();
      fetching = true;
    } else if (event.type === 'failed') end(event.code);
    else if (event.type === 'done') end(null);
    else {
      if (event.unsettled !== lastWords || event.settled) lastHeard = performance.now();
      lastWords = event.unsettled;
      to.heard(event.settled, event.unsettled);
    }
  };

  /** The sound has ended for the recognizer; it settles what it has, or is given up on. */
  const close = () => {
    if (state !== 'finishing') return;
    state = 'closed';
    window.clearTimeout(settling);
    release();
    bridge.finish(session);
    settling = window.setTimeout(() => {
      bridge.cancel(session);
      end(null);
    }, SETTLE_WITHIN);
  };

  capture.port.onmessage = (event: MessageEvent<ArrayBuffer | null>) => {
    // The worklet's answer to being asked for what it has left: nothing more comes.
    if (event.data === null) {
      close();
      return;
    }
    bridge.sound(session, event.data);
    if (state !== 'listening') return;
    // A long silence, judged on the sound itself and not on the frames drawn, which stop while the window is hidden.
    const samples = new Int16Array(event.data);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const loud = Math.sqrt(sum / Math.max(1, samples.length)) / 32768;
    room = Math.min(room * 1.002, Math.max(loud, 1e-5));
    const now = performance.now();
    if (loud > Math.max(0.004, room * 3)) lastHeard = now;
    else if (now - lastHeard > QUIET) {
      lastHeard = now;
      to.quiet();
    }
  };

  const bins = new Uint8Array(analyser.frequencyBinCount);
  const loudest = BANDS.map(() => SPOKEN);
  const draw = () => {
    analyser.getByteFrequencyData(bins);
    const bands = BANDS.map(([from, end], index) => {
      let sum = 0;
      for (let bin = from; bin < end; bin += 1) sum += bins[bin] ?? 0;
      const loud = sum / (end - from) + (TILT[index] ?? 0);
      const top = Math.max(SPOKEN, loud, (loudest[index] ?? SPOKEN) - 0.15);
      loudest[index] = top;
      return Math.max(0, Math.min(1, (loud - HUSH) / (top - HUSH)));
    });
    to.level(bands, bands.reduce((sum, band) => sum + band, 0) / BARS);
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);

  const listening: Listening = {
    finish() {
      if (state !== 'listening') return;
      state = 'finishing';
      cancelAnimationFrame(frame);
      // The end of the last word is still on its way in: heard a moment longer, then the worklet hands over the rest.
      settling = window.setTimeout(() => {
        capture.port.postMessage(null);
        // An audio thread that has stopped answers nothing; the sound is ended without its last piece.
        settling = window.setTimeout(close, 250);
      }, TAIL);
    },
    cancel() {
      if (state === 'over') return;
      state = 'over';
      cancelAnimationFrame(frame);
      window.clearTimeout(settling);
      unhear();
      release();
      bridge.cancel(session);
      if (current?.listening === listening) current = null;
    },
  };
  current = {
    listening,
    replace() {
      bridge.cancel(session);
      end('ended');
    },
  };
  // In a turn of its own, after the caller has this call's answer: it holds the `listening` before it is told anything.
  window.setTimeout(() => {
    hear = heard;
    for (const event of early.splice(0)) heard(event);
  });
  return listening;
}
