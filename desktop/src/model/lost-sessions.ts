import { createStore } from './store.ts';

export const lostSessions = createStore<readonly string[]>([]);

export function noteLost(agent: string): () => void {
  lostSessions.set((now) => [...now, agent]);
  return () =>
    lostSessions.set((now) => {
      const at = now.indexOf(agent);
      return now.filter((_, index) => index !== at);
    });
}
