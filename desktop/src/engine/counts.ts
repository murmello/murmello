import type { CountedDay, Counts, CountsSource } from '../model/counts.ts';
import { call, EngineError } from './client.ts';
import { type Json, number, objects, string } from './json.ts';

const dayOf = (said: Json): CountedDay => ({
  day: string(said, 'day') ?? '',
  sessions: number(said, 'sessions') ?? 0,
  sandboxed: number(said, 'sandboxed') ?? 0,
});

function countsOf(said: unknown): Counts | null {
  const to = string(said, 'to');
  if (!to) return null;
  return {
    on: (said as Json).on === true,
    since: string(said, 'since') ?? null,
    to,
    waiting: objects(said, 'waiting').map(dayOf),
    sent: objects(said, 'sent').map(dayOf),
  };
}

const MACHINE = 'this';

export const countsSource: CountsSource = {
  async read() {
    try {
      return countsOf(await call('GET', '/v1/counts', undefined, MACHINE));
    } catch (error) {
      if (error instanceof EngineError) return null;
      throw error;
    }
  },
  turn: async (on) => countsOf(await call('PUT', '/v1/counts', { on }, MACHINE)),
};
