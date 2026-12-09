/**
 * One of an agent's files, kept here to be shown in this computer's own viewer (Quick Look on macOS). An agent that
 * works on this computer has the file here already. One that works on another machine has it there: its engine sends
 * the file whole (`readFile`), and a copy is kept in a temporary folder, one copy a file, until the app quits.
 */

import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import type { Outcome } from './bridge.ts';

/** A file asked for: the machine its agent works on, the agent, and the file's path in the agent's folder. */
export interface Asked {
  machine: string;
  agent: string;
  path: string;
}

/** How often, at most, the part of a copy that is here is told. */
const TOLD_EVERY = 100;

/** The name a copy is kept under: the file's own, without what a file's name can't hold here. */
export function copyName(file: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is taken out of the name
  const name = (file.split('/').pop() ?? '').replace(/[\u0000-\u001f\u007f/\\:]/g, '_').slice(0, 200);
  return name && name !== '.' && name !== '..' ? name : 'file';
}

/** The copies kept here, and the one arriving: one at a time, a new one ending the one before. */
export class Copies {
  private folder: string | null = null;
  private arriving: AbortController | null = null;

  /**
   * Brings a file here from the engine it is on: the copy's path. `tell` hears how much of it is here, from 0 to 1.
   * A file brought again replaces its copy only once it is here whole. Refused with the engine's own code,
   * `files_not_sent` (an engine from before it sent files), `machine_unreachable`, `file_not_kept` (it didn't get here
   * whole, or couldn't be written) or `view_ended` (ended, or another was asked for meanwhile).
   */
  async bring(
    engine: { url: string; token: string },
    asked: Asked,
    tell: (part: number) => void,
  ): Promise<Outcome<string>> {
    this.arriving?.abort();
    const arriving = new AbortController();
    this.arriving = arriving;
    const ended = () => arriving.signal.aborted;
    try {
      const address = `${engine.url}/v1/agents/${encodeURIComponent(asked.agent)}/files/content?${new URLSearchParams({ path: asked.path })}`;
      let answer: Response;
      try {
        answer = await fetch(address, {
          headers: { Authorization: `Bearer ${engine.token}` },
          signal: arriving.signal,
        });
      } catch {
        return { failed: ended() ? 'view_ended' : 'machine_unreachable' };
      }
      if (!answer.ok || !answer.body) {
        const said = (await answer.json().catch(() => null)) as { error?: unknown } | null;
        const code = typeof said?.error === 'string' ? said.error : 'files_unavailable';
        // An engine from before this route has only the write there, or no such route at all.
        return { failed: answer.status === 405 || code === 'route_not_found' ? 'files_not_sent' : code };
      }
      const whole = Number(answer.headers.get('content-length') ?? Number.NaN);
      const named = createHash('sha256').update(`${asked.machine}\n${asked.agent}\n${asked.path}`).digest('hex');
      const folder = path.join(this.kept(), named.slice(0, 16));
      const copy = path.join(folder, copyName(asked.path));
      const partial = `${copy}.arriving`;
      let here = 0;
      let told = 0;
      const counted = new Transform({
        transform(piece: Buffer, _encoding, done) {
          here += piece.length;
          const now = Date.now();
          if (whole > 0 && now - told >= TOLD_EVERY) {
            told = now;
            tell(Math.min(1, here / whole));
          }
          done(null, piece);
        },
      });
      try {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        await pipeline(
          Readable.fromWeb(answer.body as ReadableStream),
          counted,
          createWriteStream(partial, { mode: 0o600 }),
          { signal: arriving.signal },
        );
        if (Number.isFinite(whole) && here !== whole) throw new Error('The file ended early.');
        renameSync(partial, copy);
      } catch {
        rmSync(partial, { force: true });
        return { failed: ended() ? 'view_ended' : 'file_not_kept' };
      }
      return { done: copy };
    } finally {
      if (this.arriving === arriving) this.arriving = null;
    }
  }

  /** Ends the copy arriving, if one is. */
  end(): void {
    this.arriving?.abort();
  }

  /** Ends the copy arriving and removes every copy kept. */
  clear(): void {
    this.end();
    if (this.folder) rmSync(this.folder, { recursive: true, force: true });
    this.folder = null;
  }

  /** The folder the copies are in, made when the first is asked for. */
  private kept(): string {
    this.folder ??= mkdtempSync(path.join(tmpdir(), 'murmello-opened-'));
    return this.folder;
  }
}
