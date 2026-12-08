import type { Entry } from './types.ts';

/** An entry that is the log's own, not one still arriving or only sent. */
export const logged = (entry: Entry): boolean => entry.id !== 'streaming' && !entry.id.startsWith('out');

/**
 * Where "New" goes as the person comes to a conversation: before the first of the log's entries after the last one
 * they had seen (`mark`), among those there at that moment. None when they had seen nothing of it before, when that
 * entry is not among those held (it is further back than what is read), or when nothing came after it.
 */
export function newAfter(entries: Entry[], mark: string | null): string | null {
  if (!mark) return null;
  const at = entries.findIndex((entry) => entry.id === mark);
  if (at < 0) return null;
  return entries.slice(at + 1).find(logged)?.id ?? null;
}

/**
 * Whether "New" still has a place: its entry is still there, and the person has not written since. A message of
 * their own, sent or still going out, says they have read what was new.
 */
export function stillNew(entries: Entry[], first: string): boolean {
  const at = entries.findIndex((entry) => entry.id === first);
  return at >= 0 && !entries.slice(at).some((entry) => entry.kind === 'mine' && !entry.from);
}
