import { createStore } from './store.ts';

export const sent = createStore<Record<string, number>>({});

export const noteSent = (agent: string) => sent.set((counts) => ({ ...counts, [agent]: (counts[agent] ?? 0) + 1 }));
