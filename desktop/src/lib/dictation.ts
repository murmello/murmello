import type { DictationEvent } from '../../shell/bridge.ts';
import { shell } from './shell.ts';

export const BARS = 4;
const QUIET = 8000;
const TAIL = 140;
const SETTLE_WITHIN = 2000;

const RATE = 16_000;
const BANDS = [
  [2, 6],
  [6, 16],
  [16, 36],
  [36, 64],
] as const;
const HUSH = 90;
const SPOKEN = 150;
const TILT = [0, 6, 18, 29] as const;

export type DictationProblem =
  | 'no_shell'
  | 'unsupported'
  | 'microphone'
  | 'unsupported_system'
  | 'unsupported_language'
  | 'ended'
  | 'failed';

export interface Hearing {
  heard(settled: string, unsettled: string): void;
  level(bands: readonly number[], overall: number): void;
  preparing(): void;
  quiet(): void;
  ended(problem: DictationProblem | null): void;
}

export interface Listening {
  finish(): void;
  cancel(): void;
}

let current: { listening: Listening; replace(): void } | null = null;

export async function listen(to: Hearing): Promise<Listening | DictationProblem> {
  const bridge = shell()?.dictation;
  if (!bridge) return 'no_shell';
  current?.replace();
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
    if (event.data === null) {
      close();
      return;
    }
    bridge.sound(session, event.data);
    if (state !== 'listening') return;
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
      settling = window.setTimeout(() => {
        capture.port.postMessage(null);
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
  window.setTimeout(() => {
    hear = heard;
    for (const event of early.splice(0)) heard(event);
  });
  return listening;
}
