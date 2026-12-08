/**
 * Dictation, for the page: one helper program at a time (`native/dictation`), given the sound of the microphone the
 * page listens to and telling the words macOS's own speech recognizer hears in it, as they come.
 *
 * The page opens the microphone, not the helper, so the one permission dictation needs is the app's own to hear the
 * microphone, asked for here before a dictation starts. The helper needs none (its sources say why).
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { DictationEvent, DictationHeard, Outcome } from './bridge.ts';

/** The longest piece of sound taken from the page at once: two seconds of it, far more than it sends. */
const MOST_SOUND = 64_000;
/** The longest line of words read from the helper. */
const MOST_LINE = 200_000;

type Tell = (event: DictationEvent) => void;

/** What the helper says of one dictation, as the page hears it, or null for a line that says nothing to the page. */
function heardIn(line: string): DictationHeard | null {
  let said: Record<string, unknown>;
  try {
    said = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  switch (said.type) {
    case 'preparing':
      return { type: 'preparing', progress: typeof said.progress === 'number' ? said.progress : 0 };
    case 'heard':
      return { type: 'heard', settled: text(said.settled), unsettled: text(said.unsettled) };
    case 'failed':
      return {
        type: 'failed',
        code: said.code === 'unsupported_system' || said.code === 'unsupported_language' ? said.code : 'failed',
      };
    case 'done':
      return { type: 'done' };
    default:
      return null;
  }
}

export class Dictation {
  private session = 0;
  private helper: ChildProcessWithoutNullStreams | null = null;

  /** `program` is the helper's; `allowed` answers whether the app may hear the microphone, asking the person the
   *  first time. */
  constructor(
    private readonly program: string,
    private readonly allowed: () => Promise<boolean>,
  ) {}

  /** Starts a dictation, ending the one before it: its number, which its sound and its words carry. Refused
   *  `dictation_unsupported` where there is no helper (not a Mac, or an app built without it), `microphone_denied`
   *  when the app may not hear the microphone, and `dictation_ended` when another start or a stop came meanwhile. */
  async start(tell: Tell): Promise<Outcome<number>> {
    this.stop();
    if (process.platform !== 'darwin' || !existsSync(this.program)) return { failed: 'dictation_unsupported' };
    const session = ++this.session;
    if (!(await this.allowed())) return { failed: 'microphone_denied' };
    if (session !== this.session) return { failed: 'dictation_ended' };

    const helper = spawn(this.program, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.helper = helper;
    let over = false;
    const say = (event: DictationHeard) => {
      if (over || session !== this.session) return;
      over = event.type === 'done' || event.type === 'failed';
      tell({ session, ...event });
    };
    let unread = '';
    helper.stdout.setEncoding('utf8');
    helper.stdout.on('data', (piece: string) => {
      unread += piece;
      const lines = unread.split('\n');
      unread = (lines.pop() ?? '').slice(-MOST_LINE);
      for (const line of lines) {
        const event = heardIn(line);
        if (event) say(event);
      }
    });
    // The helper's own complaints are the system's to keep; nothing reads them here.
    helper.stderr.resume();
    // A helper that has ended takes no more sound: writing to it then is no error to report.
    helper.stdin.on('error', () => {});
    helper.on('error', () => say({ type: 'failed', code: 'failed' }));
    // Ended, and everything it wrote read, without saying it was done: it failed.
    helper.on('close', () => {
      if (this.helper === helper) this.helper = null;
      say({ type: 'failed', code: 'failed' });
    });
    return { done: session };
  }

  /** A piece of the microphone's sound for a dictation: 16 kHz, mono, 16-bit samples. */
  sound(session: unknown, samples: unknown): void {
    if (session !== this.session || !this.helper?.stdin.writable) return;
    const bytes =
      samples instanceof ArrayBuffer
        ? Buffer.from(samples)
        : ArrayBuffer.isView(samples)
          ? Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)
          : null;
    if (bytes?.length && bytes.length <= MOST_SOUND) this.helper.stdin.write(bytes);
  }

  /** The sound has ended: the helper settles the words it has not yet, says it is done, and ends. */
  finish(session: unknown): void {
    if (session === this.session) this.helper?.stdin.end();
  }

  /** Ends a dictation at once; nothing more is told of it. */
  cancel(session: unknown): void {
    if (session === this.session) this.stop();
  }

  /** Ends whatever dictation there is. */
  stop(): void {
    this.session += 1;
    this.helper?.kill();
    this.helper = null;
  }
}
