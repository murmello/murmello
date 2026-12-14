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

export function isLoopback(host: string | null | undefined): boolean {
  if (!host) return false;
  return ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(host.toLowerCase().replace(/^\[|\]$/g, ''));
}

const portOf = (url: URL) => (url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80);
const pathOf = (url: URL) => (url.pathname || '/') + url.search + url.hash;

export function search(text: string): Target {
  const query = encodeURIComponent(text).replace(
    /[!'()*]/g,
    (each) => `%${each.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return { kind: 'web', url: `https://www.google.com/search?q=${query}` };
}

export function parse(text: string): Target {
  const written = text.trim();
  if (!written) return { kind: 'invalid', why: words.hint };
  if (/\s/.test(written)) return search(written);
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

export function typed(text: string): Target {
  const written = text.trim();
  if (!/^\d{1,6}$/.test(written)) return parse(text);
  const port = Number(written);
  return inRange(port) ? { kind: 'port', port, path: '/' } : { kind: 'invalid', why: words.notAPort };
}

export function address(port: number, path: string): string {
  const page = !path || path === '/' ? '' : path.startsWith('/') ? path : `/${path}`;
  return `localhost:${port}${page}`;
}

export function shown(target: Target): string | null {
  return target.kind === 'port' ? address(target.port, target.path) : target.kind === 'web' ? target.url : null;
}

export function pageURL(port: number, path: string): string {
  return `http://127.0.0.1:${port}${path.startsWith('/') ? path : `/${path || ''}`}`;
}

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

const usual = [3000, 5173, 8080, 4321, 4000, 8000, 5000, 8888];
export function firstChoice(listening: readonly number[]): number | null {
  return usual.find((port) => listening.includes(port)) ?? (listening.length ? Math.min(...listening) : null);
}
