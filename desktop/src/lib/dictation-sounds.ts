const RATE = 48_000;
const LOW = 587.33;
const HIGH = 880;
const PEAK = 0.1;

interface Note {
  at: number;
  frequency: number;
  gain: number;
  length: number;
}

function struck(note: Note, time: number): number {
  const t = time - note.at;
  if (t <= 0 || t >= note.length) return 0;
  const attack = Math.sin((Math.min(t / 0.008, 1) * Math.PI) / 2) ** 2;
  const release = Math.cos(((t / note.length) * Math.PI) / 2) ** 2;
  const ring = Math.exp(-t * 15);
  const phase = 2 * Math.PI * note.frequency * t;
  const tone = Math.sin(phase) + 0.07 * Math.exp(-t * 30) * Math.sin(2 * phase);
  return note.gain * attack * release * ring * tone;
}

export function rendered(notes: Note[], peak: number): Float32Array<ArrayBuffer> {
  const length = Math.max(...notes.map((note) => note.at + note.length));
  const samples = new Float32Array(Math.ceil(length * RATE));
  let loudest = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = notes.reduce((sum, note) => sum + struck(note, index / RATE), 0);
    samples[index] = sample;
    loudest = Math.max(loudest, Math.abs(sample));
  }
  for (let index = 0; index < samples.length; index += 1) samples[index] = ((samples[index] ?? 0) / loudest) * peak;
  return samples;
}

export const cues = {
  start: () =>
    rendered(
      [
        { at: 0, frequency: LOW, gain: 1, length: 0.16 },
        { at: 0.075, frequency: HIGH, gain: 0.8, length: 0.2 },
      ],
      PEAK,
    ),
  stop: () =>
    rendered(
      [
        { at: 0, frequency: HIGH, gain: 0.7, length: 0.16 },
        { at: 0.075, frequency: LOW, gain: 1, length: 0.24 },
      ],
      PEAK * 0.85,
    ),
};

let context: AudioContext | null = null;
const made = new Map<keyof typeof cues, AudioBuffer>();

export function playCue(cue: keyof typeof cues): void {
  try {
    context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    const output = context;
    let sound = made.get(cue);
    if (!sound) {
      const samples = cues[cue]();
      sound = output.createBuffer(1, samples.length, RATE);
      sound.copyToChannel(samples, 0);
      made.set(cue, sound);
    }
    const playing = output.createBufferSource();
    playing.buffer = sound;
    playing.connect(output.destination);
    void output.resume().then(() => playing.start());
  } catch {}
}
