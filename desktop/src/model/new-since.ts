import type { Entry } from './types.ts';

export const logged = (entry: Entry): boolean => entry.id !== 'streaming' && !entry.id.startsWith('out');

export function newAfter(entries: Entry[], mark: string | null): string | null {
  if (!mark) return null;
  const at = entries.findIndex((entry) => entry.id === mark);
  if (at < 0) return null;
  return entries.slice(at + 1).find(logged)?.id ?? null;
}

export function stillNew(entries: Entry[], first: string): boolean {
  const at = entries.findIndex((entry) => entry.id === first);
  return at >= 0 && !entries.slice(at).some((entry) => entry.kind === 'mine' && !entry.from);
}
