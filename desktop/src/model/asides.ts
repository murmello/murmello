import { createStore } from './store.ts';

export interface Aside {
  id: number;
  question: string;
  answer?: string | null;
}

export const asides = createStore<Record<string, Aside[]>>({});
let serial = 0;

export function askAside(agent: string, question: string, ask: (text: string) => Promise<string | null>): void {
  const id = ++serial;
  const set = (change: (all: Aside[]) => Aside[]) =>
    asides.set((state) => ({ ...state, [agent]: change(state[agent] ?? []) }));
  set((all) => [...all, { id, question }]);
  ask(question).then(
    (answer) => set((all) => all.map((each) => (each.id === id ? { ...each, answer } : each))),
    () => set((all) => all.map((each) => (each.id === id ? { ...each, answer: null } : each))),
  );
}

export const dismissAside = (agent: string, id: number) =>
  asides.set((state) => ({ ...state, [agent]: (state[agent] ?? []).filter((each) => each.id !== id) }));
