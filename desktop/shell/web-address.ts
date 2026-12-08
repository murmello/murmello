/**
 * What a Web tab's address bar makes of an address, as the Swift app has it
 * (`Sources/MurmurCore/BrowserAddress.swift`). localhost, by any of its names, is this computer, where an agent that
 * works here has its servers: a port of it is loaded as it is, and the bar says it as the agent prints it
 * (`localhost:8000/path`). Anything else is the web, loaded as it is; words are searched, as in a browser's bar.
 *
 * Nothing here needs Electron or a page.
 */

/** A port of the agent's machine and the page of it asked for (its path, query and fragment, encoded, from "/"); a page
 *  of the web; or not an address this opens, and why in words. */
export type Target =
  | { kind: 'port'; port: number; path: string }
  | { kind: 'web'; url: string }
  | { kind: 'invalid'; why: string };

export const words = {
  hint: 'Search or type an address, e.g. localhost:3000',
  notAnAddress: 'That isn’t an address. Type one, e.g. localhost:3000 or example.com.',
  onlyWeb: 'Only web pages open here: an address that starts with http:// or https://.',
  notAPort: 'That isn’t a port. Ports go from 1 to 65535.',
};

const inRange = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535;

/** The names of a machine itself; in a Web tab, the agent's machine. */
export function isLoopback(host: string | null | undefined): boolean {
  if (!host) return false;
  return ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(host.toLowerCase().replace(/^\[|\]$/g, ''));
}

/** A URL's port, or the one its scheme means. */
const portOf = (url: URL) => (url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80);
/** A URL's page: its path, query and fragment, as encoded. */
const pathOf = (url: URL) => (url.pathname || '/') + url.search + url.hash;

/** The search engine's page for words: everything but letters, digits and `-._~` encoded, so a `+` stays a plus. */
export function search(text: string): Target {
  const query = encodeURIComponent(text).replace(
    /[!'()*]/g,
    (each) => `%${each.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return { kind: 'web', url: `https://www.google.com/search?q=${query}` };
}

/** What was typed: localhost with its port (none is 80, or 443 with https), the web (a bare domain is https), or words
 *  to search for (anything with a space, or a name without a dot). Another scheme (`javascript:`, `about:`, `file://`)
 *  never opens. */
export function parse(text: string): Target {
  const written = text.trim();
  if (!written) return { kind: 'invalid', why: words.hint };
  if (/\s/.test(written)) return search(written);
  // `scheme:` not followed by a port's digits (`localhost:3000` is a name and its port).
  if (!written.includes('://') && /^[A-Za-z][A-Za-z0-9+.-]*:(?!\d)/.test(written))
    return { kind: 'invalid', why: words.onlyWeb };
  const scheme = /^([^:/?#]+):\/\//.exec(written)?.[1];
  if (scheme !== undefined && !['http', 'https'].includes(scheme.toLowerCase()))
    return { kind: 'invalid', why: words.onlyWeb };
  const stated = /^(?:[A-Za-z]+:\/\/)?(?:\[[^\]]*\]|[^/:?#]*):(\d+)/.exec(written)?.[1];
  if (stated !== undefined && !inRange(Number(stated))) return { kind: 'invalid', why: words.notAPort };
  let url: URL;
  try {
    url = new URL(scheme !== undefined ? written : `http://${written}`);
  } catch {
    return { kind: 'invalid', why: words.notAnAddress };
  }
  if (!url.hostname || url.username || url.password) return { kind: 'invalid', why: words.notAnAddress };
  if (isLoopback(url.hostname)) return { kind: 'port', port: portOf(url), path: pathOf(url) };
  if (scheme === undefined && !url.hostname.includes('.')) return search(written);
  if (scheme === undefined) url.protocol = 'https:';
  return { kind: 'web', url: url.href };
}

/** What was typed in a Web tab's bar: a port alone (`3000`) is that port of the agent's machine; anything else as
 *  `parse` reads it. */
export function typed(text: string): Target {
  const written = text.trim();
  if (!/^\d{1,6}$/.test(written)) return parse(text);
  const port = Number(written);
  return inRange(port) ? { kind: 'port', port, path: '/' } : { kind: 'invalid', why: words.notAPort };
}

/** The agent's address, as the agent prints it: `localhost:8000/a?b#c`, `localhost:8000` for its front page. */
export function address(port: number, path: string): string {
  const page = !path || path === '/' ? '' : path.startsWith('/') ? path : `/${path}`;
  return `localhost:${port}${page}`;
}

/** The bar's words for a target: the agent's address, or the web page's; none for one that isn't. */
export function shown(target: Target): string | null {
  return target.kind === 'port' ? address(target.port, target.path) : target.kind === 'web' ? target.url : null;
}

/** The page of one of the agent's ports, as it is loaded: its path on that port of this computer. */
export function pageURL(port: number, path: string): string {
  return `http://127.0.0.1:${port}${path.startsWith('/') ? path : `/${path || ''}`}`;
}

/** The bar's words for the page shown: a page of this computer's as the agent prints its address; nothing for a blank
 *  page. */
export function display(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  if (url.protocol === 'about:') return '';
  if (!['http:', 'https:'].includes(url.protocol) || !isLoopback(url.hostname)) return url.href;
  return address(portOf(url), pathOf(url));
}

/** Ports a dev server usually takes, most likely first: which one a Web tab opens by itself. */
const usual = [3000, 5173, 8080, 4321, 4000, 8000, 5000, 8888];
/** The port a Web tab with nothing asked opens by itself among those listening: the usual dev port, else the lowest. */
export function firstChoice(listening: readonly number[]): number | null {
  return usual.find((port) => listening.includes(port)) ?? (listening.length ? Math.min(...listening) : null);
}
