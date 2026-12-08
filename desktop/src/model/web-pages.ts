import { shell } from '../lib/shell.ts';
import { createStore } from './store.ts';
import { anotherOf, showTab, ui, viewOf } from './ui.ts';
import { webSettings } from './web-settings.ts';

/** A page open in one of an agent's Web tabs, as a reply mentions it: `@web`, `@web-2`, after the tab. */
export interface WebPageOpen {
  /** The tab, and the word it is mentioned by. */
  tab: string;
  /** The address its bar says. */
  address: string;
  /** Its web contents' id, by which the shell draws it; null until it is attached. */
  page: () => number | null;
}

/** Each agent's open Web pages, by tab: kept by the Web tabs while they show a page. */
export const webPages = createStore<Record<string, Record<string, WebPageOpen>>>({});

export function openWebPage(agent: string, open: WebPageOpen): void {
  webPages.set((all) => ({ ...all, [agent]: { ...all[agent], [open.tab]: open } }));
}

export function closeWebPage(agent: string, tab: string): void {
  webPages.set((all) => {
    if (!all[agent]?.[tab]) return all;
    const { [tab]: _gone, ...rest } = all[agent];
    return { ...all, [agent]: rest };
  });
}

/** Addresses asked to open in a Web tab (a link in a reply), for the tab to take when it is drawn, by agent and tab. */
const asked = new Map<string, string>();
const listeners = new Set<() => void>();
const keyOf = (agent: string, tab: string) => `${agent}\n${tab}`;

export const linkAsked = {
  /** The address asked of this tab, taken (asked once, opened once). */
  take(agent: string, tab: string): string | undefined {
    const address = asked.get(keyOf(agent, tab));
    asked.delete(keyOf(agent, tab));
    return address;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** A link in an agent's reply: in a new Web tab beside the agent, as a browser opens a link in a new tab, where the
 *  person keeps that on (the Web tab's More settings); else, or with no agent to open it beside, in their browser. Only
 *  an address on the web opens. */
export function openLink(agent: string | null, url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (!agent || !webSettings.get().linksInside) {
    shell()?.openOutside(url);
    return;
  }
  openInWebTab(agent, url);
}

/** The published pages that opened by themselves, by agent. */
const published = new Map<string, Set<string>>();

/** A page the agent published, in a new Web tab beside it, the first time only: published again (a new version, a
 *  reply that links it) it is the page already opened, which moves to its new version by itself. */
export function openPublished(agent: string, url: string): void {
  const opened = published.get(agent) ?? new Set<string>();
  published.set(agent, opened);
  if (opened.has(url)) return;
  opened.add(url);
  openInWebTab(agent, url);
}

/** An address on the web, in a new Web tab beside the agent, shown. */
export function openInWebTab(agent: string, url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const tab = anotherOf(viewOf(ui.get(), agent), 'web');
  asked.set(keyOf(agent, tab), url);
  showTab(agent, tab);
  for (const listener of [...listeners]) listener();
}
