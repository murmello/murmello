import { execFile } from 'node:child_process';
import path from 'node:path';

export function fromHome(written: string, home: string): string {
  const text = written.trim();
  if (text === '~') return home;
  return text.startsWith('~/') ? path.join(home, ...text.slice(2).split('/')) : text || home;
}

export function toHome(real: string, home: string): string {
  if (real === home) return '~';
  const inside = path.relative(home, real);
  return inside && !inside.startsWith('..') && !path.isAbsolute(inside)
    ? `~/${inside.split(path.sep).join('/')}`
    : real;
}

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
