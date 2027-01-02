import type { ChangedFile, DiffLine } from '../model/types.ts';
import { type Json, number, objects, string } from './json.ts';

export function changesOf(changes: Json | undefined): ChangedFile[] {
  return objects(changes, 'files').map((file) => {
    const lines: DiffLine[] = [];
    const hunks: { header: string; at: number }[] = [];
    for (const hunk of objects(file, 'hunks')) {
      hunks.push({ header: string(hunk, 'header') ?? '', at: lines.length });
      let old = number(hunk, 'oldStart') ?? 0;
      let now = number(hunk, 'newStart') ?? 0;
      for (const line of objects(hunk, 'lines')) {
        const text = string(line, 'text') ?? '';
        const kind = string(line, 'kind');
        if (kind === 'added') lines.push({ kind: 'plus', n: now++, text });
        else if (kind === 'removed') lines.push({ kind: 'minus', n: old++, text });
        else {
          lines.push({ kind: 'same', n: now, text });
          old++;
          now++;
        }
      }
    }
    const status = string(file, 'status');
    return {
      path: string(file, 'path') ?? '',
      status: status === 'added' ? 'new' : status === 'deleted' ? 'deleted' : 'edited',
      added: number(file, 'additions') ?? 0,
      removed: number(file, 'deletions') ?? 0,
      lines,
      ...(hunks.length ? { hunks } : {}),
      ...(file.cut === true ? { cut: true } : {}),
    };
  });
}
