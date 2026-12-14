import type { Source } from './source.ts';
import { createStore, useStore } from './store.ts';

const sizes = createStore<Record<string, number>>({});
const asked = new Map<string, number>();
const FRESH = 60_000;

export function measureWorktrees(source: Source, agent: string, paths: string[]): void {
  const now = Date.now();
  for (const path of paths) {
    if (now - (asked.get(path) ?? 0) < FRESH) continue;
    asked.set(path, now);
    void source.worktreeSize(agent, path).then((bytes) => {
      if (bytes !== null && sizes.get()[path] !== bytes) sizes.set((known) => ({ ...known, [path]: bytes }));
    });
  }
}

export function forgetWorktreeSize(path: string): void {
  asked.delete(path);
  if (path in sizes.get()) sizes.set(({ [path]: _gone, ...left }) => left);
}

export const useWorktreeSizes = (): Record<string, number> => useStore(sizes, (state) => state);
