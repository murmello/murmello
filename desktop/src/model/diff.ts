export type LineKind = 'context' | 'added' | 'deleted' | 'hunk';
export type Line = { kind: LineKind; old?: number; new?: number; text: string };
export type Side = { number?: number; text: string; kind: LineKind };
export type Row = { left?: Side; right?: Side };

export function parse(diff: string): Line[] {
  const lines: Line[] = [];
  let old = 0,
    after = 0,
    hunks = 0;
  const body = diff.endsWith('\n') ? diff.slice(0, -1) : diff;
  if (!body) return [];
  for (const raw of body.split('\n')) {
    if (raw.startsWith('@@')) {
      const parts = raw.split(' ').filter(Boolean);
      const start = (prefix: string) => {
        const part = parts.find((each) => each.startsWith(prefix) && each.length > 1);
        const value = part ? Number(part.slice(1).split(',')[0]) : NaN;
        return Number.isInteger(value) ? value : undefined;
      };
      old = start('-') ?? old;
      after = start('+') ?? after;
      if (hunks > 0) {
        const close = raw.indexOf('@@', 2);
        lines.push({ kind: 'hunk', text: close < 0 ? '' : raw.slice(close + 2).trim() });
      }
      hunks += 1;
      continue;
    }
    if (hunks === 0 || raw.startsWith('\\')) continue;
    const text = raw.slice(1);
    if (raw.startsWith('+')) {
      lines.push({ kind: 'added', new: after, text });
      after += 1;
    } else if (raw.startsWith('-')) {
      lines.push({ kind: 'deleted', old, text });
      old += 1;
    } else {
      lines.push({ kind: 'context', old, new: after, text });
      old += 1;
      after += 1;
    }
  }
  return lines;
}

export function sideBySide(lines: Line[]): Row[] {
  const rows: Row[] = [];
  let deleted: Line[] = [],
    added: Line[] = [];
  const flush = () => {
    for (let index = 0; index < Math.max(deleted.length, added.length); index += 1) {
      const left = deleted[index],
        right = added[index];
      rows.push({
        ...(left
          ? {
              left: {
                ...(left.old !== undefined ? { number: left.old } : {}),
                text: left.text,
                kind: 'deleted' as const,
              },
            }
          : {}),
        ...(right
          ? {
              right: {
                ...(right.new !== undefined ? { number: right.new } : {}),
                text: right.text,
                kind: 'added' as const,
              },
            }
          : {}),
      });
    }
    deleted = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === 'deleted') {
      if (added.length) flush();
      deleted.push(line);
    } else if (line.kind === 'added') added.push(line);
    else if (line.kind === 'context') {
      flush();
      rows.push({
        left: { ...(line.old !== undefined ? { number: line.old } : {}), text: line.text, kind: 'context' },
        right: { ...(line.new !== undefined ? { number: line.new } : {}), text: line.text, kind: 'context' },
      });
    } else {
      flush();
      rows.push({ left: { text: line.text, kind: 'hunk' }, right: { text: line.text, kind: 'hunk' } });
    }
  }
  flush();
  return rows;
}
