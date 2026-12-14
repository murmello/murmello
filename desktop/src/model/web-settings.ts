import { createStore } from './store.ts';

export interface WebSettings {
  linksInside: boolean;
  openWritten: boolean;
}

export const DEFAULT_WEB: WebSettings = { linksInside: true, openWritten: true };

const KEY = 'murmello.web-settings.1';

function webFrom(value: unknown): WebSettings {
  const kept = (value ?? {}) as Record<string, unknown>;
  return {
    linksInside: typeof kept.linksInside === 'boolean' ? kept.linksInside : DEFAULT_WEB.linksInside,
    openWritten: typeof kept.openWritten === 'boolean' ? kept.openWritten : DEFAULT_WEB.openWritten,
  };
}

function read(): WebSettings {
  try {
    return webFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_WEB;
  }
}

export const webSettings = createStore<WebSettings>(read());

export function setWeb(change: Partial<WebSettings>): void {
  webSettings.set((now) => webFrom({ ...now, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(webSettings.get()));
  } catch {}
}
