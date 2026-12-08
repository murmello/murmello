import { createStore } from './store.ts';

/**
 * How Changes draws a diff, the same for every agent and kept across restarts: the old and the new side by side or in
 * one column, long lines wrapped or scrolled, and whether a change that is only of spaces is left out. The last is
 * the engine's to do (it reads the diff again without them); the other two only change how the page draws.
 */
export interface ChangesView {
  beside: boolean;
  wrap: boolean;
  hideWhitespace: boolean;
}

const KEY = 'murmello.changes.1';

/** What was kept, as far as it is what this expects: anything else is as if nothing were kept. */
function kept(): ChangesView {
  const view: ChangesView = { beside: false, wrap: false, hideWhitespace: false };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (stored && typeof stored === 'object')
      for (const name of ['beside', 'wrap', 'hideWhitespace'] as const)
        if ((stored as Record<string, unknown>)[name] === true) view[name] = true;
  } catch {
    // Nothing kept that can be read: the first time, or storage that can't be reached.
  }
  return view;
}

export const changesView = createStore<ChangesView>(kept());

export function setChangesView(patch: Partial<ChangesView>): void {
  changesView.set((view) => ({ ...view, ...patch }));
  try {
    localStorage.setItem(KEY, JSON.stringify(changesView.get()));
  } catch {
    // It holds for this run of the app all the same.
  }
}
