import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { DictationEvent, DictationHeard, Outcome } from './bridge.ts';

const MOST_SOUND = 64_000;
const MOST_LINE = 200_000;

type Tell = (event: DictationEvent) => void;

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

  constructor(
    private readonly program: string,
    private readonly allowed: () => Promise<boolean>,
  ) {}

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
    helper.stderr.resume();
    helper.stdin.on('error', () => {});
    helper.on('error', () => say({ type: 'failed', code: 'failed' }));
    helper.on('close', () => {
      if (this.helper === helper) this.helper = null;
      say({ type: 'failed', code: 'failed' });
    });
    return { done: session };
  }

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

  finish(session: unknown): void {
    if (session === this.session) this.helper?.stdin.end();
  }

  cancel(session: unknown): void {
    if (session === this.session) this.stop();
  }

  stop(): void {
    this.session += 1;
    this.helper?.kill();
    this.helper = null;
  }
}
