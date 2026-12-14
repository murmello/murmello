import * as tabs from './pane-tabs.ts';
import { createStore } from './store.ts';

export type Layout = tabs.PaneTabs;

const idPattern = /^[A-Za-z0-9_.:-]{1,80}$/;
const keyOf = (agent: string, tab: string) =>
  `murmello.terminal-panes.${tab === 'terminal' ? agent : `${agent}:${tab}`}`;

export function keptLayout(agent: string, tab = 'terminal'): Layout | null {
  try {
    return tabs.restore(JSON.parse(localStorage.getItem(keyOf(agent, tab)) ?? 'null'), idPattern);
  } catch {
    return null;
  }
}

function keepLayout(agent: string, layout: Layout | null, tab = 'terminal'): void {
  try {
    if (layout) localStorage.setItem(keyOf(agent, tab), JSON.stringify(layout));
    else localStorage.removeItem(keyOf(agent, tab));
  } catch {}
}

export function keepShell(agent: string, tab: string, shell: string): void {
  keepLayout(agent, tabs.first(shell), tab);
}

export function keptShells(agent: string, tab: string): string[] {
  const kept = keptLayout(agent, tab);
  if (!kept) return [];
  const front = tabs.focusedPane(kept)?.selected;
  const all = tabs.tabs(kept);
  return front ? [front, ...all.filter((id) => id !== front)] : all;
}

export function shellsOf(
  agent: string,
  terminalTabs: readonly string[],
  ids: readonly string[],
): Map<string, string | null> {
  const shown = new Map<string, string | null>();
  const taken = new Set<string>();
  const there = new Set(ids);
  for (const tab of terminalTabs) {
    const its = keptShells(agent, tab).find((id) => there.has(id) && !taken.has(id)) ?? null;
    if (its) taken.add(its);
    shown.set(tab, its);
  }
  const loose = ids.filter((id) => !taken.has(id));
  for (const tab of terminalTabs) if (!shown.get(tab)) shown.set(tab, loose.shift() ?? null);
  return shown;
}

export type TerminalAsk = 'end';
export const terminalAsked = createStore<{ agent: string; tab: string; ask: TerminalAsk } | null>(null);
export const askTerminal = (agent: string, tab: string, ask: TerminalAsk) =>
  terminalAsked.set(() => ({ agent, tab, ask }));
