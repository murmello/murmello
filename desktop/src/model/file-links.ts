import type { Reading } from './files-model.ts';

const AT_LINE = /:\d+(?::\d+)?$/;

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
  return path.includes('/') || /\.[A-Za-z0-9_-]{1,10}$/.test(path) ? path : null;
}

function unescaped(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

export const linkedPath = (target: string, place: string): string | null => pathIn(unescaped(target), place);

const KEPT = 3_000;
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

export function fileAt(files: Reading, agent: string, path: string): Promise<boolean> {
  const cut = path.lastIndexOf('/');
  const folder = cut < 0 ? '' : path.slice(0, cut);
  const key = `${agent}\n${folder}`;
  const now = Date.now();
  let kept = listed.get(key);
  if (!kept || now - kept.at >= KEPT) {
    for (const [old, list] of listed) if (now - list.at >= KEPT) listed.delete(old);
    kept = { at: now, names: filesIn(files, folder).catch(() => null) };
    listed.set(key, kept);
  }
  return kept.names.then((names) => names?.has(path.slice(cut + 1)) ?? false);
}
