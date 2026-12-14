export interface DiffRow {
  kind: 'same' | 'add' | 'del';
  text: string;
}

const MOST = 600;

export function lineDiff(before: string, after: string): { rows: DiffRow[] | null; added: number; removed: number } {
  const lines = (text: string) => (text ? text.replace(/\n$/, '').split('\n') : []);
  const a = lines(before);
  const b = lines(after);
  if (a.length > MOST || b.length > MOST) return { rows: null, added: b.length, removed: a.length };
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
