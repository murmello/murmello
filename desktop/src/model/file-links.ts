import type { Reading } from './files-model.ts';
import { PICTURE } from './pictures.ts';

/** How a path an agent wrote may end: a line, or a line and a column. */
const AT_LINE = /:\d+(?::\d+)?$/;

/**
 * What an agent wrote, in a code span or as a link's target, as a path from the top of its folder (`place`) where it
 * could be one of its files: one word, not an address on the web, with a folder in it or a name with an ending. A
 * full path counts only inside the folder. Whether a file is there is `fileAt`'s to say.
 */
export function pathIn(written: string, place: string): string | null {
  let path = written.trim().replace(AT_LINE, '');
  if (!path || path.length > 400 || /[\s<>"'`|*?;{}$=,]/.test(path)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//') || path.startsWith('~')) return null;
  if (path.startsWith('/')) {
    const top = place.replace(/\/+$/, '');
    if (!top || !path.startsWith(`${top}/`)) return null;
    path = path.slice(top.length + 1);
  }
  path = path.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  if (!path || path.split('/').some((part) => part === '' || part === '.' || part === '..')) return null;
  // `README` alone is a word; `src/README` and `README.md` are paths.
  return path.includes('/') || /\.[A-Za-z0-9_-]{1,10}$/.test(path) ? path : null;
}

/** A link's target as it was written, before it was made safe for an address. */
function unescaped(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** A link's target as a path of the agent's, where it could be one. */
export const linkedPath = (target: string, place: string): string | null => pathIn(unescaped(target), place);

/** A reply's code spans and its links' targets. */
const NAMED = /`([^`\n]+)`|\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;

/** The most pictures shown under one reply. */
const MOST_PICTURES = 8;

/** The pictures a reply names, in a code span or as a link's target: each path once, in the order written. */
export function picturesNamed(text: string, place: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(NAMED)) {
    const path = match[1] !== undefined ? pathIn(match[1], place) : linkedPath(match[2] ?? '', place);
    if (path && PICTURE.test(path) && !found.includes(path)) found.push(path);
    if (found.length === MOST_PICTURES) break;
  }
  return found;
}

/** How long a folder's list is given again without reading it: every path of a conversation is asked about at once. */
const KEPT = 3_000;
/** The most of a folder that is read to find a name in it: four pages of the engine's largest. */
const PAGE = 500;
const MOST_PAGES = 4;

const listed = new Map<string, { at: number; names: Promise<Set<string> | null> }>();

async function filesIn(files: Reading, folder: string): Promise<Set<string>> {
  const names = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const listing = await files.browse(folder, cursor, PAGE);
    for (const entry of listing.entries) if (entry.kind !== 'folder') names.add(entry.name);
    if (!listing.next) break;
    cursor = listing.next;
  }
  return names;
}

/** Whether one of an agent's files is at a path from the top of its folder, as its folder's list says now. */
export function fileAt(files: Reading, agent: string, path: string): Promise<boolean> {
  const cut = path.lastIndexOf('/');
  const folder = cut < 0 ? '' : path.slice(0, cut);
  const key = `${agent}\n${folder}`;
  const now = Date.now();
  let kept = listed.get(key);
  if (!kept || now - kept.at >= KEPT) {
    // Lists no longer given again are let go, so the lists kept stay those of what is on screen.
    for (const [old, list] of listed) if (now - list.at >= KEPT) listed.delete(old);
    // A folder that isn't there has no files in it.
    kept = { at: now, names: filesIn(files, folder).catch(() => null) };
    listed.set(key, kept);
  }
  return kept.names.then((names) => names?.has(path.slice(cut + 1)) ?? false);
}
