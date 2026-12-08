/** Where dictated words go in a draft. The draft holds only words that are settled; the words still being heard are
 *  shown in the box at the place they will go (`shown`), and typing while they show changes the draft around them
 *  (`typed`). Places are counted in characters of the draft unless said otherwise. */

/** A draft as its box shows it while words are heard: the unsettled ones are `text` from `from` up to `to`. */
export interface Shown {
  text: string;
  from: number;
  to: number;
}

const spaceBefore = /[\s([{“‘]$/u;
const wordAfter = /^[\p{L}\p{N}]/u;

/** Words as they sit at a place in a draft: apart from the word before them and from one right after. */
function fitted(draft: string, at: number, words: string): string {
  const said = words.trim();
  if (!said) return '';
  const before = draft.slice(0, at);
  const lead = before && !spaceBefore.test(before) ? ' ' : '';
  const trail = wordAfter.test(draft.slice(at)) ? ' ' : '';
  return lead + said + trail;
}

/** The draft with words put in at a place, and where they end. */
export function placed(draft: string, at: number, words: string): { text: string; end: number } {
  const piece = fitted(draft, at, words);
  return { text: draft.slice(0, at) + piece + draft.slice(at), end: at + piece.length };
}

/** The draft as its box shows it with unsettled words at a place. */
export function shown(draft: string, at: number, unsettled: string): Shown {
  const { text, end } = placed(draft, at, unsettled);
  return { text, from: at, to: end };
}

/** What the box shows became `next` by the person's hand (typing, deleting, pasting) while unsettled words showed:
 *  the draft after it, where the unsettled words now go, and whether the change was all `after` them. The unsettled
 *  words are not text yet, so they cannot be changed: what was typed across them goes in front of them, and only the
 *  draft's own characters are deleted. */
export function typed(draft: string, was: Shown, next: string): { text: string; at: number; after: boolean } {
  const before = draft.slice(0, was.from);
  const after = draft.slice(was.from);
  // One change is what differs between a common start and a common end.
  let start = 0;
  const most = Math.min(was.text.length, next.length);
  while (start < most && was.text[start] === next[start]) start += 1;
  let end = 0;
  while (end < most - start && was.text[was.text.length - 1 - end] === next[next.length - 1 - end]) end += 1;
  const put = next.slice(start, next.length - end);
  const cutEnd = was.text.length - end;

  // No unsettled words showing: the box showed the draft itself, and the place moves with what changed before it.
  if (was.to === was.from) {
    const at = cutEnd <= was.from ? was.from + next.length - was.text.length : Math.min(was.from, start + put.length);
    return { text: next, at, after: false };
  }
  // All of it after the unsettled words: it happened in the draft's end.
  if (start >= was.to) {
    const edited = after.slice(0, start - was.to) + put + after.slice(cutEnd - was.to);
    return { text: before + edited, at: was.from, after: true };
  }
  // Else it began before them or in them: what was typed ends the draft's start, in front of them.
  const kept = before.slice(0, Math.min(start, was.from)) + put + before.slice(Math.min(cutEnd, was.from));
  return { text: kept + after.slice(Math.max(0, cutEnd - was.to)), at: kept.length, after: false };
}

/** Where a place in what the box showed is once it shows something else: `was` and `now` are the unsettled words'
 *  stretch before and after, and `settled` whether words were settled in between. A place before the stretch stays,
 *  one after it moves as the stretch grew, and one in it follows its end, where the next word appears. A caret the
 *  person put right in front of words still unsettled stays there. */
export function moved(place: number, was: Shown, now: Shown, settled: boolean): number {
  if (place < was.from) return place;
  if (place > was.to) return place + (now.to - was.to);
  if (place === was.from && was.to > was.from && !settled) return place;
  return now.to;
}
