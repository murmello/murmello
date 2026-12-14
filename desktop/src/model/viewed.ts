import { createStore } from './store.ts';
import type { ChangedFile } from './types.ts';

export type Marks = Record<string, string>;

export type Viewed = Record<
  string,
  {
    at: number;
    views: Record<string, Marks>;
  }
>;

export type Standing = 'viewed' | 'changed' | 'none';

const KEY = 'murmello.viewed.1';
const AGENTS = 30;
const VIEWS = 12;

export function signatureOf(file: ChangedFile): string {
  let hash = 0x811c9dc5;
  const take = (text: string) => {
    for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  };
  take(file.status);
  if (!file.lines.length) take(`\n${file.added},${file.removed}`);
  for (const line of file.lines) {
    take(line.kind === 'plus' ? '\n+' : line.kind === 'minus' ? '\n-' : '\n ');
    take(line.text);
  }
  return `${file.lines.length}.${(hash >>> 0).toString(36)}`;
}

export const viewKey = (shown: unknown, base: string): string => `${JSON.stringify(shown ?? null)}|${base}`;

export function standingOf(marks: Marks | undefined, file: ChangedFile): Standing {
  const mark = marks?.[file.path];
  if (typeof mark !== 'string') return 'none';
  return mark === signatureOf(file) ? 'viewed' : 'changed';
}

export function marked(
  all: Viewed,
  agent: string,
  view: string,
  files: readonly ChangedFile[],
  path: string,
  on: boolean,
  now: number,
): Viewed {
  const listed = new Map(files.map((file) => [file.path, file]));
  const before = all[agent]?.views ?? {};
  const marks = Object.entries(before[view] ?? {}).filter(([each]) => each !== path && listed.has(each));
  const file = listed.get(path);
  if (on && file) marks.push([path, signatureOf(file)]);
  const views = Object.entries(before).filter(([each]) => each !== view);
  if (marks.length) views.push([view, Object.fromEntries(marks)]);
  const agents = Object.entries(all).filter(([each]) => each !== agent);
  if (views.length) agents.push([agent, { at: now, views: Object.fromEntries(views.slice(-VIEWS)) }]);
  return Object.fromEntries(agents.sort(([, a], [, b]) => b.at - a.at).slice(0, AGENTS));
}

export function viewedFrom(value: unknown): Viewed {
  if (!value || typeof value !== 'object') return {};
  const all: Viewed = {};
  for (const [agent, kept] of Object.entries(value)) {
    const { at, views } = (kept ?? {}) as { at?: unknown; views?: unknown };
    if (typeof at !== 'number' || !Number.isFinite(at) || !views || typeof views !== 'object') continue;
    const sound: [string, Marks][] = [];
    for (const [view, marks] of Object.entries(views)) {
      if (!marks || typeof marks !== 'object') continue;
      const signed = Object.entries(marks).filter((mark): mark is [string, string] => typeof mark[1] === 'string');
      if (signed.length) sound.push([view, Object.fromEntries(signed)]);
    }
    if (sound.length) all[agent] = { at, views: Object.fromEntries(sound) };
  }
  return all;
}

function read(): Viewed {
  try {
    return viewedFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}

export const viewed = createStore<Viewed>(read());

export function setViewed(agent: string, view: string, files: readonly ChangedFile[], path: string, on: boolean): void {
  viewed.set((all) => marked(all, agent, view, files, path, on, Date.now()));
  try {
    localStorage.setItem(KEY, JSON.stringify(viewed.get()));
  } catch {}
}
