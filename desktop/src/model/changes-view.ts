import { createStore } from './store.ts';

export interface ChangesView {
  beside: boolean;
  wrap: boolean;
  hideWhitespace: boolean;
}

const KEY = 'murmello.changes.1';

function kept(): ChangesView {
  const view: ChangesView = { beside: false, wrap: false, hideWhitespace: false };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (stored && typeof stored === 'object')
      for (const name of ['beside', 'wrap', 'hideWhitespace'] as const)
        if ((stored as Record<string, unknown>)[name] === true) view[name] = true;
  } catch {}
  return view;
}

export const changesView = createStore<ChangesView>(kept());

export function setChangesView(patch: Partial<ChangesView>): void {
  changesView.set((view) => ({ ...view, ...patch }));
  try {
    localStorage.setItem(KEY, JSON.stringify(changesView.get()));
  } catch {}
}
