import { createStore } from './store.ts';

/** How many messages the person has sent each agent from this window, by the agent's id. A conversation in view goes
 *  to its end at each, wherever it was scrolled to: what was just sent is in sight, and the reply is followed. */
export const sent = createStore<Record<string, number>>({});

export const noteSent = (agent: string) => sent.set((counts) => ({ ...counts, [agent]: (counts[agent] ?? 0) + 1 }));
