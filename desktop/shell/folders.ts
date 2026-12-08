/** A folder's path as a person writes it and as the system knows it. In the interface a person's own folder is `~`
 *  and the parts of a path are joined by `/`, on every system. */

import { execFile } from 'node:child_process';
import path from 'node:path';

/** The system's path for one written in the interface: `~/code` in a home of `/Users/alex` is `/Users/alex/code`.
 *  Anything that does not begin at `~` is taken as it is. */
export function fromHome(written: string, home: string): string {
  const text = written.trim();
  if (text === '~') return home;
  return text.startsWith('~/') ? path.join(home, ...text.slice(2).split('/')) : text || home;
}

/** The interface's path for one of the system's: the home folder and what is inside it begin at `~`. */
export function toHome(real: string, home: string): string {
  if (real === home) return '~';
  const inside = path.relative(home, real);
  return inside && !inside.startsWith('..') && !path.isAbsolute(inside)
    ? `~/${inside.split(path.sep).join('/')}`
    : real;
}

/** The top folder of the repository a folder is in, written as the interface writes one; null when it is in none. */
/** A folder's repository's branches: the one checked out there (null when none is, a detached HEAD), and the rest,
 *  its own first and then those of its remotes, each once, most recently changed first. Empty outside a repository. */
export function branches(written: string, home: string): Promise<{ current: string | null; branches: string[] }> {
  const folder = fromHome(written, home);
  const git = (args: string[]) =>
    new Promise<string | null>((resolve) =>
      execFile('git', ['-C', folder, ...args], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (error, out) =>
        resolve(error ? null : out),
      ),
    );
  return Promise.all([
    git(['symbolic-ref', '--quiet', '--short', 'HEAD']),
    git(['for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/heads', 'refs/remotes']),
  ]).then(([head, refs]) => {
    const current = head?.trim() || null;
    const listed = (refs ?? '')
      .split('\n')
      .map((ref) => ref.trim())
      // A remote's HEAD points at one of its branches, which is listed itself.
      .filter((ref) => ref && !ref.endsWith('/HEAD'))
      .map((ref) => ref.replace(/^refs\/(heads|remotes)\//, ''));
    const all = [...new Set([...(current ? [current] : []), ...listed])];
    return { current, branches: all };
  });
}

export function repository(written: string, home: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-C', fromHome(written, home), 'rev-parse', '--show-toplevel'],
      { timeout: 5000 },
      (error, out) => {
        const top = out.trim();
        resolve(error || !top ? null : toHome(top, home));
      },
    );
  });
}
