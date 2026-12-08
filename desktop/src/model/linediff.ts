/** A line of a change as an edit step shows it: kept, added or removed. */
export interface DiffRow {
  kind: 'same' | 'add' | 'del';
  text: string;
}

/** The most lines a side may have for its rows to be worked out; past it, only the counts are. */
const MOST = 600;

/**
 * The rows that turn `before` into `after`, line by line (their longest common run kept, the rest removed then added),
 * with the kept lines far from a change folded down to a few around it. Past `MOST` lines a side, no rows: the counts
 * alone, as each side's lines.
 */
export function lineDiff(before: string, after: string): { rows: DiffRow[] | null; added: number; removed: number } {
  // A text's last line break ends its last line; it is no line of its own.
  const lines = (text: string) => (text ? text.replace(/\n$/, '').split('\n') : []);
  const a = lines(before);
  const b = lines(after);
  if (a.length > MOST || b.length > MOST) return { rows: null, added: b.length, removed: a.length };
  // The common run's length from each pair of places onward, then a walk along it.
  const width = b.length + 1;
  const run = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      run[i * width + j] =
        a[i] === b[j]
          ? (run[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(run[(i + 1) * width + j] ?? 0, run[i * width + j + 1] ?? 0);
  const rows: DiffRow[] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      rows.push({ kind: 'same', text: a[i] ?? '' });
      i += 1;
      j += 1;
    } else if (i < a.length && (j >= b.length || (run[(i + 1) * width + j] ?? 0) >= (run[i * width + j + 1] ?? 0))) {
      rows.push({ kind: 'del', text: a[i] ?? '' });
      i += 1;
    } else {
      rows.push({ kind: 'add', text: b[j] ?? '' });
      j += 1;
    }
  }
  return {
    rows: folded(rows),
    added: rows.filter((row) => row.kind === 'add').length,
    removed: rows.filter((row) => row.kind === 'del').length,
  };
}

/** Kept lines more than `AROUND` from a change folded into one `…` row. */
const AROUND = 2;
function folded(rows: DiffRow[]): DiffRow[] {
  const near = rows.map((_, at) =>
    rows.slice(Math.max(0, at - AROUND), at + AROUND + 1).some((row) => row.kind !== 'same'),
  );
  const out: DiffRow[] = [];
  rows.forEach((row, at) => {
    if (row.kind !== 'same' || near[at]) out.push(row);
    else if (out.at(-1)?.text !== '…' || out.at(-1)?.kind !== 'same') out.push({ kind: 'same', text: '…' });
  });
  return out;
}
