import { createStore } from './store.ts';
import type { DiffLine } from './types.ts';

/** A review of an agent's changes: comments on their lines, kept until they are sent to it together as one message,
 *  so it starts on them once the person has read everything and not at the first. A line has one comment at most.
 *  Kept for each agent while the window is open. */

/** A comment and the line it is on: the file's path, the line's number and kind, and its text as it was commented. */
export interface LineComment {
  id: number;
  path: string;
  n: number;
  kind: DiffLine['kind'];
  line: string;
  text: string;
}

/** Each agent's comments, in the order they were made. */
export const reviews = createStore<Record<string, LineComment[]>>({});
let serial = 0;

/** Whether a comment is on a line of a file: the same path, kind and number. */
export const isOn = (comment: LineComment, path: string, line: Pick<DiffLine, 'kind' | 'n'>): boolean =>
  comment.path === path && comment.kind === line.kind && comment.n === line.n;

/** Keeps a comment on a line of an agent's changes. One already on that line is changed, in its place. */
export function keepComment(agent: string, path: string, line: DiffLine, text: string): void {
  const said = text.trim();
  if (!said) return;
  reviews.set((all) => {
    const kept = all[agent] ?? [];
    const on = { path, n: line.n, kind: line.kind, line: line.text, text: said };
    return {
      ...all,
      [agent]: kept.some((each) => isOn(each, path, line))
        ? kept.map((each) => (isOn(each, path, line) ? { ...on, id: each.id } : each))
        : [...kept, { ...on, id: ++serial }],
    };
  });
}

export const removeComment = (agent: string, id: number) =>
  reviews.set((all) => ({ ...all, [agent]: (all[agent] ?? []).filter((each) => each.id !== id) }));

export const clearReview = (agent: string) =>
  reviews.set((all) => (all[agent]?.length ? { ...all, [agent]: [] } : all));

/** A line as words: its number, and that it was removed when it was. */
export const lineWords = (line: Pick<DiffLine, 'kind' | 'n'>): string =>
  `line ${line.n}${line.kind === 'minus' ? ', removed' : ''}`;

/** A review's comments in the order they are listed and sent: by their file's place among the changed files (`paths`),
 *  then by line, a removed line before the one put at its number. Comments on files no longer listed come last, by
 *  path. */
export function inOrder(comments: readonly LineComment[], paths: readonly string[]): LineComment[] {
  const places = new Map(paths.map((path, place) => [path, place]));
  const place = (comment: LineComment) => places.get(comment.path) ?? paths.length;
  return [...comments].sort(
    (a, b) =>
      place(a) - place(b) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
      a.n - b.n ||
      Number(b.kind === 'minus') - Number(a.kind === 'minus'),
  );
}

/** How much of a line's own text a message quotes, in characters. */
const QUOTED = 120;

/** Text as code in Markdown: between runs of backticks one longer than the longest it holds, so one around most text
 *  and two around text that holds a backtick, with a space inside where the text begins or ends with one. */
function asCode(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Where a comment is, as a message says it: its file, its line, and the line's own text after them, so the agent
 *  finds the line even when the numbers have moved. The text is trimmed and cut short; a blank line has none to quote. */
function where(comment: LineComment): string {
  const text = [...comment.line.trim()];
  const quoted = text.length > QUOTED ? `${text.slice(0, QUOTED).join('').trimEnd()}…` : text.join('');
  return `\`${comment.path}\`, ${lineWords(comment)}${quoted ? ` (${asCode(quoted)})` : ''}`;
}

/** A review as the one message that is sent: a comment alone as a sentence, several as a numbered list under a line
 *  that says what they are, in order (`inOrder`). A comment of several lines keeps them, set in under its number. */
export function reviewMessage(comments: readonly LineComment[], paths: readonly string[]): string {
  const ordered = inOrder(comments, paths);
  const [only] = ordered;
  if (!only) return '';
  if (ordered.length === 1) return `In ${where(only)}: ${only.text}`;
  const items = ordered.map((each, at) => {
    const number = `${at + 1}. `;
    return `${number}${where(each)}: ${each.text.replace(/\n(?=.)/g, `\n${' '.repeat(number.length)}`)}`;
  });
  return `Review of your changes:\n\n${items.join('\n')}`;
}
