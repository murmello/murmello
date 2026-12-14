import { createStore } from './store.ts';
import type { DiffLine } from './types.ts';

export interface LineComment {
  id: number;
  path: string;
  n: number;
  kind: DiffLine['kind'];
  line: string;
  text: string;
}

export const reviews = createStore<Record<string, LineComment[]>>({});
let serial = 0;

export const isOn = (comment: LineComment, path: string, line: Pick<DiffLine, 'kind' | 'n'>): boolean =>
  comment.path === path && comment.kind === line.kind && comment.n === line.n;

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

export const lineWords = (line: Pick<DiffLine, 'kind' | 'n'>): string =>
  `line ${line.n}${line.kind === 'minus' ? ', removed' : ''}`;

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

const QUOTED = 120;

function asCode(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function where(comment: LineComment): string {
  const text = [...comment.line.trim()];
  const quoted = text.length > QUOTED ? `${text.slice(0, QUOTED).join('').trimEnd()}…` : text.join('');
  return `\`${comment.path}\`, ${lineWords(comment)}${quoted ? ` (${asCode(quoted)})` : ''}`;
}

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
