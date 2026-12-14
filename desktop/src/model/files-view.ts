import { createStore } from './store.ts';

export const TREE = { min: 0.15, initial: 0.4, max: 0.8 } as const;

const KEY = 'murmello.files.1';

export const treeShare = (share: number) => Math.min(TREE.max, Math.max(TREE.min, share));

function kept(): number {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const share = stored && typeof stored === 'object' ? (stored as { tree?: unknown }).tree : undefined;
    if (typeof share === 'number' && Number.isFinite(share)) return treeShare(share);
  } catch {}
  return TREE.initial;
}

export const filesView = createStore<{ tree: number }>({ tree: kept() });

export function setTreeShare(share: number): void {
  filesView.set(() => ({ tree: treeShare(share) }));
  try {
    localStorage.setItem(KEY, JSON.stringify(filesView.get()));
  } catch {}
}
