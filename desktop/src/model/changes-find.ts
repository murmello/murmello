import type { ChangedFile } from './types.ts';

export const PATH = -1;

export interface Found {
  path: string;
  line: number;
  from: number;
  to: number;
}

export interface Hit {
  from: number;
  to: number;
  n: number;
}

export function findIn(
  files: readonly ChangedFile[],
  words: string,
  order?: (file: ChangedFile) => readonly number[],
): Found[] {
  const found: Found[] = [];
  if (!words) return found;
  const sought = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const seek = (path: string, line: number, text: string) => {
    for (const hit of text.matchAll(sought)) found.push({ path, line, from: hit.index, to: hit.index + hit[0].length });
  };
  for (const file of files) {
    seek(file.path, PATH, file.path);
    for (const at of order ? order(file) : file.lines.keys()) seek(file.path, at, file.lines[at]?.text ?? '');
  }
  return found;
}

export function byLine(found: readonly Found[]): Map<string, Map<number, Hit[]>> {
  const files = new Map<string, Map<number, Hit[]>>();
  found.forEach(({ path, line, from, to }, n) => {
    const lines = files.get(path) ?? new Map<number, Hit[]>();
    files.set(path, lines);
    lines.set(line, [...(lines.get(line) ?? []), { from, to, n }]);
  });
  return files;
}
