import type { ChangedFile } from './types.ts';

/** Find in Changes: where some words stand in the changes shown, in each file's path and in every line of every
 *  file, drawn or not. The words are taken as typed, spaces and all, and a letter matches in either case. */

/** The `line` of a place found in a file's path. */
export const PATH = -1;

/** One place the words stand: the file by its path, the line by its place in the file's list (`PATH` for the path
 *  itself), and where in that text. */
export interface Found {
  path: string;
  line: number;
  from: number;
  to: number;
}

/** A place found as its line draws it: where in the line's text, and its place among all that was found. */
export interface Hit {
  from: number;
  to: number;
  n: number;
}

/** Every place the words stand, in the order the tab shows them: file by file, a file's path before its lines.
 *  `order` gives a file's lines in the order they are drawn, where that is not the order of its list. */
export function findIn(
  files: readonly ChangedFile[],
  words: string,
  order?: (file: ChangedFile) => readonly number[],
): Found[] {
  const found: Found[] = [];
  if (!words) return found;
  // Sought as a pattern only for its `i`: every character of the words stands for itself.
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

/** What was found, by file and then by line, as the lines draw it. */
export function byLine(found: readonly Found[]): Map<string, Map<number, Hit[]>> {
  const files = new Map<string, Map<number, Hit[]>>();
  found.forEach(({ path, line, from, to }, n) => {
    const lines = files.get(path) ?? new Map<number, Hit[]>();
    files.set(path, lines);
    lines.set(line, [...(lines.get(line) ?? []), { from, to, n }]);
  });
  return files;
}
