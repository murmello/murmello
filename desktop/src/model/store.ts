import { useSyncExternalStore } from 'react';

/** A value that changes, and a way to hear that it did. State is replaced, never edited in place, so a part that is
 *  the same object as before is a part that did not change. */
export interface Store<T> {
  get(): T;
  set(next: T | ((state: T) => T)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      const value = typeof next === 'function' ? (next as (state: T) => T)(state) : next;
      if (Object.is(value, state)) return;
      state = value;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The part of a store a component shows; the component draws again only when that part changes. `pick` returns
 *  something already in the state or a plain value, never an object made on the spot (which would differ every time). */
export function useStore<T, S>(store: Store<T>, pick: (state: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => pick(store.get()));
}
