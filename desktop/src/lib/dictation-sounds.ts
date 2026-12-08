/** Murmello's own two sounds for dictation, made here rather than played from files: two soft notes a fifth apart,
 *  like a small wooden bar struck with a felt mallet. Listening begins on the lower then the higher; it ends on the
 *  higher then the lower, a little quieter and left to ring a little longer, so the two are told apart without
 *  looking. Both are short and well under the level of speech. */

const RATE = 48_000;
/** The two notes: D5 and the A above it. */
const LOW = 587.33;
const HIGH = 880;
/** The loudest a sound's samples get, of full scale: about -20 dB. */
const PEAK = 0.1;

interface Note {
  /** When it is struck, in seconds from the sound's start. */
  at: number;
  frequency: number;
  /** How loud beside the sound's other note. */
  gain: number;
  /** How long it rings, in seconds. */
  length: number;
}

/** One sample of a note: a sine with a little of its octave for the mallet's touch, struck over a few milliseconds
 *  (no click), dying away as a struck bar does, and eased to nothing at its end (no click there either). */
function struck(note: Note, time: number): number {
  const t = time - note.at;
  if (t <= 0 || t >= note.length) return 0;
  const attack = Math.sin((Math.min(t / 0.008, 1) * Math.PI) / 2) ** 2;
  const release = Math.cos(((t / note.length) * Math.PI) / 2) ** 2;
  const ring = Math.exp(-t * 15);
  const phase = 2 * Math.PI * note.frequency * t;
  // The octave dies away faster than the note, so the sound starts bright and ends round.
  const tone = Math.sin(phase) + 0.07 * Math.exp(-t * 30) * Math.sin(2 * phase);
  return note.gain * attack * release * ring * tone;
}

/** A sound's samples, its loudest at `peak`. */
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
  /** Listening begins: up. */
  start: () =>
    rendered(
      [
        { at: 0, frequency: LOW, gain: 1, length: 0.16 },
        { at: 0.075, frequency: HIGH, gain: 0.8, length: 0.2 },
      ],
      PEAK,
    ),
  /** Listening ended: down. */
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

/** Plays one of the two sounds, at the level it was made at. */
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
    // A page that has made no sound yet may have its output held until it is resumed.
    void output.resume().then(() => playing.start());
  } catch {
    // No sound output: dictation works without its sounds.
  }
}
