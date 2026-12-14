import { createStore } from './store.ts';
import { showTab } from './ui.ts';

export const revealed = createStore<{ agent: string; path: string } | null>(null);

export function revealFile(agent: string, path: string): void {
  showTab(agent, 'files');
  revealed.set({ agent, path });
}

export function takeRevealed(agent: string): string | null {
  const asked = revealed.get();
  if (asked?.agent !== agent) return null;
  revealed.set(null);
  return asked.path;
}
