import { useCallback, useEffect, useRef, useState } from 'react';
import { createStore, useStore } from './store.ts';

/**
 * What the app last read, kept so a screen shows it the moment it opens: the screen draws the last reading at once
 * and reads again behind it, and only a reading that turned out different is drawn again. A reading is kept under a
 * name for this run of the app, and between runs where its reader says so (`lasting`), in the page's own storage
 * with the rest of what the app keeps there.
 */

const PREFIX = 'murmello.kept.1.';

/** The readings of this run, by name. */
const readings = createStore<Record<string, unknown>>({});
/** What storage held under a name when it was first looked for, read once: `undefined` for nothing. */
const before = new Map<string, unknown>();

function stored(name: string): unknown {
  if (!before.has(name)) {
    let found: unknown;
    try {
      const text = localStorage.getItem(PREFIX + name);
      if (text !== null) found = JSON.parse(text);
    } catch {
      // Nothing kept that can be read: the first time, or storage that can't be reached.
    }
    before.set(name, found);
  }
  return before.get(name);
}

/** The reading kept under a name: this run's, else the last run's where it lasts. */
const keptAs = (state: Record<string, unknown>, name: string, lasting: boolean): unknown =>
  Object.hasOwn(state, name) ? state[name] : lasting ? stored(name) : undefined;

/** Keeps a reading. One that says what the kept one says leaves the kept one as it is, so nothing is drawn again. */
function keep(name: string, value: unknown, lasting: boolean): void {
  const state = readings.get();
  const was = keptAs(state, name, lasting);
  const same = was !== undefined && JSON.stringify(was) === JSON.stringify(value);
  if (!same || !Object.hasOwn(state, name)) readings.set((now) => ({ ...now, [name]: same ? was : value }));
  if (!lasting || same) return;
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    // It holds for this run of the app all the same.
  }
}

/** The reading kept under a name, for a reader that keeps its own state and only starts from what was kept. */
export const keptReading = <T>(name: string, lasting = false): T | undefined =>
  keptAs(readings.get(), name, lasting) as T | undefined;

/** Keeps a reading under a name, for such a reader. */
export const keepReading = (name: string, value: unknown, lasting = false): void => keep(name, value, lasting);

export interface Kept<T> {
  /** The last reading: the kept one until a new one answers. `undefined` when there has never been one. */
  value: T | undefined;
  /** A read is under way. */
  reading: boolean;
  /** Why the last read failed, in the words it came with; what was kept stays. */
  problem: string | null;
  /** Reads again, behind what shows. */
  again: () => Promise<void>;
  /** Changes what is kept without a read, for what the person just did to show at once: a new value, or one made
   *  from the kept one (left alone when nothing is kept). */
  change: (next: T | ((now: T) => T)) => void;
}

/**
 * A reading kept under `name` and read again as the component opens and whenever the name changes. `read` rejects
 * with words. A null name reads nothing. Only the latest read's answer is kept: one overtaken answers into nothing.
 */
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
