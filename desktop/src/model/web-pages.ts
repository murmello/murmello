import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { offersTab } from '../lib/web.ts';
import { createStore } from './store.ts';
import { anotherOf, showTab, ui, viewOf } from './ui.ts';
import { webSettings } from './web-settings.ts';

export interface WebPageOpen {
  tab: string;
  address: string;
  page: () => number | null;
}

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

const asked = new Map<string, string>();
const listeners = new Set<() => void>();
const keyOf = (agent: string, tab: string) => `${agent}\n${tab}`;

export const linkAsked = {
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

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|[^/:]+\.localhost)([:/]|$)/i;

export function openLink(agent: string | null, url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (!offersTab('web')) {
    if (LOOPBACK.test(url)) toast('That page is on the machine, and a browser can’t open it yet.');
    else window.open(url, '_blank', 'noopener');
    return;
  }
  if (!agent || !webSettings.get().linksInside) {
    shell()?.openOutside(url);
    return;
  }
  openInWebTab(agent, url);
}

const published = new Map<string, Set<string>>();

export function openPublished(agent: string, url: string): void {
  if (!offersTab('web')) return;
  const opened = published.get(agent) ?? new Set<string>();
  published.set(agent, opened);
  if (opened.has(url)) return;
  opened.add(url);
  openInWebTab(agent, url);
}

export function openInWebTab(agent: string, url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const tab = anotherOf(viewOf(ui.get(), agent), 'web');
  asked.set(keyOf(agent, tab), url);
  showTab(agent, tab);
  for (const listener of [...listeners]) listener();
}
