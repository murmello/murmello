export interface Shown {
  text: string;
  from: number;
  to: number;
}

const spaceBefore = /[\s([{“‘]$/u;
const wordAfter = /^[\p{L}\p{N}]/u;

function fitted(draft: string, at: number, words: string): string {
  const said = words.trim();
  if (!said) return '';
  const before = draft.slice(0, at);
  const lead = before && !spaceBefore.test(before) ? ' ' : '';
  const trail = wordAfter.test(draft.slice(at)) ? ' ' : '';
  return lead + said + trail;
}

export function placed(draft: string, at: number, words: string): { text: string; end: number } {
  const piece = fitted(draft, at, words);
  return { text: draft.slice(0, at) + piece + draft.slice(at), end: at + piece.length };
}

export function shown(draft: string, at: number, unsettled: string): Shown {
  const { text, end } = placed(draft, at, unsettled);
  return { text, from: at, to: end };
}

export function typed(draft: string, was: Shown, next: string): { text: string; at: number; after: boolean } {
  const before = draft.slice(0, was.from);
  const after = draft.slice(was.from);
  let start = 0;
  const most = Math.min(was.text.length, next.length);
  while (start < most && was.text[start] === next[start]) start += 1;
  let end = 0;
  while (end < most - start && was.text[was.text.length - 1 - end] === next[next.length - 1 - end]) end += 1;
  const put = next.slice(start, next.length - end);
  const cutEnd = was.text.length - end;

  if (was.to === was.from) {
    const at = cutEnd <= was.from ? was.from + next.length - was.text.length : Math.min(was.from, start + put.length);
    return { text: next, at, after: false };
  }
  if (start >= was.to) {
    const edited = after.slice(0, start - was.to) + put + after.slice(cutEnd - was.to);
    return { text: before + edited, at: was.from, after: true };
  }
  const kept = before.slice(0, Math.min(start, was.from)) + put + before.slice(Math.min(cutEnd, was.from));
  return { text: kept + after.slice(Math.max(0, cutEnd - was.to)), at: kept.length, after: false };
}

export function moved(place: number, was: Shown, now: Shown, settled: boolean): number {
  if (place < was.from) return place;
  if (place > was.to) return place + (now.to - was.to);
  if (place === was.from && was.to > was.from && !settled) return place;
  return now.to;
}
