import { useCallback, useEffect, useRef, useState } from 'react';
import { createStore, useStore } from './store.ts';

const PREFIX = 'murmello.kept.1.';

const readings = createStore<Record<string, unknown>>({});
const before = new Map<string, unknown>();

function stored(name: string): unknown {
  if (!before.has(name)) {
    let found: unknown;
    try {
      const text = localStorage.getItem(PREFIX + name);
      if (text !== null) found = JSON.parse(text);
    } catch {}
    before.set(name, found);
  }
  return before.get(name);
}

const keptAs = (state: Record<string, unknown>, name: string, lasting: boolean): unknown =>
  Object.hasOwn(state, name) ? state[name] : lasting ? stored(name) : undefined;

function keep(name: string, value: unknown, lasting: boolean): void {
  const state = readings.get();
  const was = keptAs(state, name, lasting);
  const same = was !== undefined && JSON.stringify(was) === JSON.stringify(value);
  if (!same || !Object.hasOwn(state, name)) readings.set((now) => ({ ...now, [name]: same ? was : value }));
  if (!lasting || same) return;
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {}
}

export const keptReading = <T>(name: string, lasting = false): T | undefined =>
  keptAs(readings.get(), name, lasting) as T | undefined;

export const keepReading = (name: string, value: unknown, lasting = false): void => keep(name, value, lasting);

export interface Kept<T> {
  value: T | undefined;
  reading: boolean;
  problem: string | null;
  again: () => Promise<void>;
  change: (next: T | ((now: T) => T)) => void;
}

export function useKept<T>(name: string | null, read: () => Promise<T>, options: { lasting?: boolean } = {}): Kept<T> {
  const lasting = options.lasting === true;
  const value = useStore(readings, (state) => (name === null ? undefined : keptAs(state, name, lasting))) as
    | T
    | undefined;
  const [reading, setReading] = useState(name !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const reads = useRef(read);
  reads.current = read;
  const asked = useRef(0);

  const again = useCallback(async () => {
    asked.current += 1;
    const mine = asked.current;
    setProblem(null);
    if (name === null) {
      setReading(false);
      return;
    }
    setReading(true);
    try {
      const found = await reads.current();
      if (mine === asked.current) keep(name, found, lasting);
    } catch (failed) {
      if (mine === asked.current) setProblem(failed instanceof Error ? failed.message : 'It couldn’t be read.');
    } finally {
      if (mine === asked.current) setReading(false);
    }
  }, [name, lasting]);
  useEffect(() => {
    void again();
  }, [again]);

  const change = useCallback(
    (next: T | ((now: T) => T)) => {
      if (name === null) return;
      if (typeof next !== 'function') {
        keep(name, next, lasting);
        return;
      }
      const now = keptAs(readings.get(), name, lasting);
      if (now !== undefined) keep(name, (next as (now: T) => T)(now as T), lasting);
    },
    [name, lasting],
  );
  return { value, reading, problem, again, change };
}
