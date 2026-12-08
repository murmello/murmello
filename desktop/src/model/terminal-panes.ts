import * as tabs from './pane-tabs.ts';
import { createStore } from './store.ts';

// Each Terminal tab shows one of the agent's shells, its own. Which one is kept per tab as a layout of the web client's
// `pane-tabs.ts` holding that shell alone, by its id, never its link, so a kept tab finds its shell again between
// launches. Which shells there are is the source's to say; the tabs only show them.

export type Layout = tabs.PaneTabs;

/** What a terminal's id may be, for a kept layout to be read back: the server's sessions (`shell`, `shell-2`…) and the
 *  demo's ids alike. */
const idPattern = /^[A-Za-z0-9_.:-]{1,80}$/;
/** Where a Terminal tab's shell is kept: the agent's first Terminal tab's under the agent, another's under the agent
 *  and the tab (`terminal-2`). */
const keyOf = (agent: string, tab: string) =>
  `murmello.terminal-panes.${tab === 'terminal' ? agent : `${agent}:${tab}`}`;

/** The layout kept for an agent's Terminal tab on this machine; null when none is, or what is kept doesn't read as one. */
export function keptLayout(agent: string, tab = 'terminal'): Layout | null {
  try {
    return tabs.restore(JSON.parse(localStorage.getItem(keyOf(agent, tab)) ?? 'null'), idPattern);
  } catch {
    // Nothing kept, or storage this page can't use.
    return null;
  }
}

function keepLayout(agent: string, layout: Layout | null, tab = 'terminal'): void {
  try {
    if (layout) localStorage.setItem(keyOf(agent, tab), JSON.stringify(layout));
    else localStorage.removeItem(keyOf(agent, tab));
  } catch {
    // Storage this page can't use: the tab's shell is known as long as the page lasts.
  }
}

/** Keeps `shell` as the one `tab` shows. */
export function keepShell(agent: string, tab: string, shell: string): void {
  keepLayout(agent, tabs.first(shell), tab);
}

/** The shells a tab's kept layout holds, the one it showed first. A layout of before a tab held one shell can hold
 *  several. */
export function keptShells(agent: string, tab: string): string[] {
  const kept = keptLayout(agent, tab);
  if (!kept) return [];
  const front = tabs.focusedPane(kept)?.selected;
  const all = tabs.tabs(kept);
  return front ? [front, ...all.filter((id) => id !== front)] : all;
}

/** Which of an agent's shells (`ids`) each of its open Terminal tabs shows, the tabs in their order: the one it kept,
 *  unless a tab before it has it; a tab with none takes a shell no tab shows, the first tabs first (the first shell,
 *  which is always there, or one opened elsewhere). Null for a tab left with none: it opens a new one. */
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

/** What a key asks of one of `agent`'s Terminal tabs (`tab`): its shell ended, and the tab closed with it. Kept until
 *  that tab takes it, which may be drawn only after the key showed it. */
export type TerminalAsk = 'end';
export const terminalAsked = createStore<{ agent: string; tab: string; ask: TerminalAsk } | null>(null);
export const askTerminal = (agent: string, tab: string, ask: TerminalAsk) =>
  terminalAsked.set(() => ({ agent, tab, ask }));
