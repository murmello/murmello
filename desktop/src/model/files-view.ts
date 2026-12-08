import { createStore } from './store.ts';

/**
 * How the Files tab shares its height while a file is read: the tree's share of the room it and the file have, the
 * same for every agent and kept across restarts. The line between the two drags it.
 */
export const TREE = { min: 0.15, initial: 0.4, max: 0.8 } as const;

const KEY = 'murmello.files.1';

export const treeShare = (share: number) => Math.min(TREE.max, Math.max(TREE.min, share));

/** What was kept, as far as it is a share: anything else is as if nothing were kept. */
function kept(): number {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const share = stored && typeof stored === 'object' ? (stored as { tree?: unknown }).tree : undefined;
    if (typeof share === 'number' && Number.isFinite(share)) return treeShare(share);
  } catch {
    // Nothing kept that can be read: the first time, or storage that can't be reached.
  }
  return TREE.initial;
}

export const filesView = createStore<{ tree: number }>({ tree: kept() });

export function setTreeShare(share: number): void {
  filesView.set(() => ({ tree: treeShare(share) }));
  try {
    localStorage.setItem(KEY, JSON.stringify(filesView.get()));
  } catch {
    // It holds for this run of the app all the same.
  }
}
