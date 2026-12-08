import { createStore } from './store.ts';
import type { ChangedFile } from './types.ts';

/** The files of an agent's changes the person has read and ticked off as viewed, as on a pull request's page. A mark
 *  holds only for a file's changes as they were when it was made: it keeps their signature, and a file whose changes
 *  sign differently since is not viewed until it is ticked again or its changes go back. Marks are kept for each agent
 *  and each view of its changes, on this machine between launches. */

/** A view's marks: each ticked file's path, and the signature its changes had when it was ticked. */
export type Marks = Record<string, string>;

export type Viewed = Record<
  string,
  {
    /** When the agent's marks last changed (ms): the agents whose marks changed longest ago are forgotten first. */
    at: number;
    /** Its marks by view (`viewKey`), the view that changed last at the end. */
    views: Record<string, Marks>;
  }
>;

/** How a file stands in a view's marks: ticked with its changes as they were, ticked but changed since, or not ticked. */
export type Standing = 'viewed' | 'changed' | 'none';

const KEY = 'murmello.viewed.1';
/** How many agents' marks are kept, and how many views of each agent's changes. */
const AGENTS = 30;
const VIEWS = 12;

/** A signature of a file's changes as they are shown: what happened to the file, and each line's kind and text. A
 *  line's number is left out, so lines changed further up the file don't make a new one. A file with no lines to show
 *  (one too large to show) signs by how many lines were added and removed instead, so its mark still comes off when
 *  it changes. Changes that sign differently differ; ones that sign the same are, near enough, the same (the count of
 *  lines, and 32 bits of FNV-1a over them). */
export function signatureOf(file: ChangedFile): string {
  let hash = 0x811c9dc5;
  const take = (text: string) => {
    for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  };
  take(file.status);
  if (!file.lines.length) take(`\n${file.added},${file.removed}`);
  for (const line of file.lines) {
    // No line's text holds a line break, so one before each line's kind keeps the lines apart.
    take(line.kind === 'plus' ? '\n+' : line.kind === 'minus' ? '\n-' : '\n ');
    take(line.text);
  }
  return `${file.lines.length}.${(hash >>> 0).toString(36)}`;
}

/** The view a mark belongs to: what Changes shows, taken whole whatever kind of thing it is, and the branch it is
 *  compared with. A file ticked in one view is not ticked in another. */
export const viewKey = (shown: unknown, base: string): string => `${JSON.stringify(shown ?? null)}|${base}`;

export function standingOf(marks: Marks | undefined, file: ChangedFile): Standing {
  const mark = marks?.[file.path];
  // A path can be the name of something every object has (`constructor`): only a signature is a mark.
  if (typeof mark !== 'string') return 'none';
  return mark === signatureOf(file) ? 'viewed' : 'changed';
}

/** The marks with a file ticked (`on`) or unticked in one view of an agent's changes. Only the marks of files the view
 *  lists now (`files`) stay, a view or an agent left with none is forgotten, and so are all but the views and the
 *  agents that changed last. */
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

/** What was kept, taking only what has the shape of marks: anything else is left out. */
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

/** Ticks a file off in one view of an agent's changes, or unticks it; kept at once. */
export function setViewed(agent: string, view: string, files: readonly ChangedFile[], path: string, on: boolean): void {
  viewed.set((all) => marked(all, agent, view, files, path, on, Date.now()));
  try {
    localStorage.setItem(KEY, JSON.stringify(viewed.get()));
  } catch {
    // Not kept: the marks hold until the page closes.
  }
}
