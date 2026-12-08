import { createStore } from './store.ts';
import { showTab } from './ui.ts';

/** A file asked to be shown in an agent's Files tab (from a path in its conversation, from its changes): the tab
 *  opens, and the file in it once its list is read. It waits here until that tab takes it, which it does once. */
export const revealed = createStore<{ agent: string; path: string } | null>(null);

/** Shows a file of an agent's, its path from the top of its folder, in its Files tab. */
export function revealFile(agent: string, path: string): void {
  showTab(agent, 'files');
  revealed.set({ agent, path });
}

/** The file an agent's first Files tab was asked to show, taken: the next to ask finds none. */
export function takeRevealed(agent: string): string | null {
  const asked = revealed.get();
  if (asked?.agent !== agent) return null;
  revealed.set(null);
  return asked.path;
}
