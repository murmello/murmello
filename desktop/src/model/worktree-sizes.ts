import type { Source } from './source.ts';
import { createStore, useStore } from './store.ts';

/**
 * What each worktree takes on disk, by its folder, as last measured in this run of the app. Measuring walks the whole
 * folder, which takes a while for a large one, so it is asked apart from the list, a worktree at a time, each answer
 * showing as it comes; what was measured shows until it is measured again.
 */
const sizes = createStore<Record<string, number>>({});
/** When each was last asked. */
const asked = new Map<string, number>();
/** One asked this recently isn't asked again. */
const FRESH = 60_000;

/** Measures the worktrees in these folders through an agent of their repository, behind what shows. */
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

/** A removed worktree takes nothing: one made in its folder again is measured afresh. */
export function forgetWorktreeSize(path: string): void {
  asked.delete(path);
  if (path in sizes.get()) sizes.set(({ [path]: _gone, ...left }) => left);
}

/** Every measured worktree's bytes, by its folder. */
export const useWorktreeSizes = (): Record<string, number> => useStore(sizes, (state) => state);
