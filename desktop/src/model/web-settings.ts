import { createStore } from './store.ts';

/** The Web tab's settings, in its menu under More settings: kept on this machine, for every agent at once. */
export interface WebSettings {
  /** A link in an agent's reply opens in a Web tab beside it, not in the person's own browser. */
  linksInside: boolean;
  /** What an agent makes opens as it makes it: a page, picture or note it writes in its folder in its Files tab, a page
   *  it publishes in a Web tab. */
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

/** Changes a setting; kept at once. */
export function setWeb(change: Partial<WebSettings>): void {
  webSettings.set((now) => webFrom({ ...now, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(webSettings.get()));
  } catch {
    // Not kept: it holds until the page closes.
  }
}
