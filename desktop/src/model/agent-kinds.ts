import { createStore } from './store.ts';

export interface AgentKind {
  id: string;
  name: string;
  command: string;
}

const TERMINAL = 'terminal';
export const MOST = 24;
const NAME_LENGTH = 40;
const COMMAND_LENGTH = 400;

const KEY = 'murmello.agent-kinds.1';

const FIRST: readonly AgentKind[] = [{ id: 'first', name: 'Claude Code', command: 'claude' }];

function kindFrom(value: unknown): AgentKind | null {
  if (!value || typeof value !== 'object') return null;
  const kept = value as Record<string, unknown>;
  if (typeof kept.id !== 'string' || !kept.id || kept.id === TERMINAL) return null;
  return {
    id: kept.id,
    name: typeof kept.name === 'string' ? kept.name.slice(0, NAME_LENGTH) : '',
    command: typeof kept.command === 'string' ? kept.command.slice(0, COMMAND_LENGTH) : '',
  };
}

function kindsFrom(value: unknown): AgentKind[] {
  if (!Array.isArray(value)) return [...FIRST];
  const seen = new Set<string>();
  return value
    .flatMap((each) => {
      const kind = kindFrom(each);
      if (!kind || seen.has(kind.id)) return [];
      seen.add(kind.id);
      return [kind];
    })
    .slice(0, MOST);
}

function read(): AgentKind[] {
  try {
    return kindsFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return [...FIRST];
  }
}

export const agentKinds = createStore<AgentKind[]>(read());

function set(change: (now: AgentKind[]) => AgentKind[]): void {
  agentKinds.set((now) => kindsFrom(change(now)));
  try {
    localStorage.setItem(KEY, JSON.stringify(agentKinds.get()));
  } catch {}
}

export const changeKind = (id: string, change: Partial<Omit<AgentKind, 'id'>>) =>
  set((now) => now.map((each) => (each.id === id ? { ...each, ...change } : each)));

export function addKind(first: Partial<Omit<AgentKind, 'id'>> = {}): string | null {
  if (agentKinds.get().length >= MOST) return null;
  const id = `own-${Math.random().toString(36).slice(2, 8)}`;
  set((now) => [...now, { id, name: first.name ?? '', command: first.command ?? '' }]);
  return id;
}

export const removeKind = (id: string) => set((now) => now.filter((each) => each.id !== id));

export function moveKind(id: string, by: -1 | 1): void {
  set((now) => {
    const from = now.findIndex((each) => each.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= now.length) return now;
    const moved = [...now];
    [moved[from], moved[to]] = [moved[to] as AgentKind, moved[from] as AgentKind];
    return moved;
  });
}

export const kindName = (kind: Pick<AgentKind, 'name' | 'command'>) =>
  kind.name.trim() || kind.command.trim() || 'Untitled';

export const startable = (kinds: readonly AgentKind[]) => kinds.filter((each) => each.command.trim());
