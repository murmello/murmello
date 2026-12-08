/** Cookies brought into the Web tabs' store from another browser on this computer: the person picks the browser (and
 *  its profile), then the sites whose cookies come over. Chromium browsers (Chrome, Arc, Dia, Comet, Brave, Edge,
 *  Vivaldi, Opera, Chromium) keep their cookies encrypted with a key in the login keychain, which macOS asks the person
 *  to share the first time; Firefox and Zen keep them plain, and Safari in a file of its own, which macOS lets only an
 *  app with Full Disk Access read. A browser whose data macOS keeps from this app is still offered, said to be kept
 *  from it, so the person can allow it. The databases are read from a copy, so a browser that is open keeps its own. */

import { execFile } from 'node:child_process';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type { CookiesSetDetails, Session } from 'electron';
import type { CookieSite, CookieSource, Outcome } from './bridge.ts';

interface Chromium {
  kind: 'chromium';
  name: string;
  /** Its folder under Application Support. */
  folder: string;
  /** The keychain item its key is kept under. */
  keychain: string;
}
interface Firefox {
  kind: 'firefox';
  name: string;
  folder: string;
}
interface Safari {
  kind: 'safari';
  name: string;
}
type Browser = Chromium | Firefox | Safari;

// Each Chromium browser keeps its key under its own name and "Safe Storage", as Chromium names it.
const browsers: Browser[] = [
  { kind: 'safari', name: 'Safari' },
  { kind: 'chromium', name: 'Chrome', folder: 'Google/Chrome', keychain: 'Chrome Safe Storage' },
  { kind: 'chromium', name: 'Arc', folder: 'Arc/User Data', keychain: 'Arc Safe Storage' },
  { kind: 'chromium', name: 'Dia', folder: 'Dia/User Data', keychain: 'Dia Safe Storage' },
  { kind: 'chromium', name: 'Comet', folder: 'Comet', keychain: 'Comet Safe Storage' },
  { kind: 'chromium', name: 'Brave', folder: 'BraveSoftware/Brave-Browser', keychain: 'Brave Safe Storage' },
  { kind: 'chromium', name: 'Edge', folder: 'Microsoft Edge', keychain: 'Microsoft Edge Safe Storage' },
  { kind: 'chromium', name: 'Vivaldi', folder: 'Vivaldi', keychain: 'Vivaldi Safe Storage' },
  { kind: 'chromium', name: 'Opera', folder: 'com.operasoftware.Opera', keychain: 'Opera Safe Storage' },
  { kind: 'chromium', name: 'Chromium', folder: 'Chromium', keychain: 'Chromium Safe Storage' },
  { kind: 'firefox', name: 'Firefox', folder: 'Firefox' },
  { kind: 'firefox', name: 'Zen', folder: 'zen' },
];

/** Safari's cookies: in its container since Safari 13, before that in the person's own Cookies folder. */
const safariFiles = () => [
  path.join(homedir(), 'Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies'),
  path.join(homedir(), 'Library/Cookies/Cookies.binarycookies'),
];

const support = () => path.join(homedir(), 'Library', 'Application Support');

/** A browser's profile with cookies: the browser, its profile's folder, and the name the person gave it; or a browser
 *  whose data macOS keeps from this app (`blocked`), with no profile known. */
interface Found {
  id: string;
  browser: Browser;
  database: string;
  profile: string;
  blocked: boolean;
}

/** The error macOS gives an app it keeps from a folder: its privacy settings, or a sandbox it runs in. */
const isBlocked = (error: unknown) => ['EPERM', 'EACCES'].includes((error as { code?: string } | null)?.code ?? '');
const blockedOne = (browser: Browser, database = ''): Found => ({
  id: browser.name,
  browser,
  database,
  profile: '',
  blocked: true,
});

function chromiumProfiles(browser: Chromium): Found[] {
  const root = path.join(support(), browser.folder);
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch (error) {
    return isBlocked(error) ? [blockedOne(browser)] : [];
  }
  let names: Record<string, { name?: string }> = {};
  try {
    const state = JSON.parse(readFileSync(path.join(root, 'Local State'), 'utf8')) as {
      profile?: { info_cache?: Record<string, { name?: string }> };
    };
    names = state.profile?.info_cache ?? {};
  } catch {
    // No list of profiles: their folders' names say them.
  }
  // Profiles have folders of their own; a browser with one profile only may keep it at its top (Opera).
  const folders = entries.filter((each) => each === 'Default' || /^Profile \d+$/.test(each));
  return (folders.length ? folders : ['']).flatMap((folder) => {
    const database = [path.join(root, folder, 'Network', 'Cookies'), path.join(root, folder, 'Cookies')].find(
      existsSync,
    );
    if (!database) return [];
    return [
      {
        id: `${browser.name}:${folder}`,
        browser,
        database,
        profile: names[folder]?.name ?? (folder || browser.name),
        blocked: false,
      },
    ];
  });
}

function firefoxProfiles(browser: Firefox): Found[] {
  const root = path.join(support(), browser.folder, 'Profiles');
  let folders: string[] = [];
  try {
    folders = readdirSync(root);
  } catch (error) {
    return isBlocked(error) ? [blockedOne(browser)] : [];
  }
  return folders.flatMap((folder) => {
    const database = path.join(root, folder, 'cookies.sqlite');
    if (!existsSync(database)) return [];
    // Its folder is `<random>.<name>`.
    return [
      {
        id: `${browser.name}:${folder}`,
        browser,
        database,
        profile: folder.replace(/^[^.]*\./, ''),
        blocked: false,
      },
    ];
  });
}

function safariProfiles(browser: Safari): Found[] {
  for (const file of safariFiles()) {
    try {
      // Opened, not only looked at: macOS shows a protected file's details and refuses only its opening.
      closeSync(openSync(file, 'r'));
      return [{ id: browser.name, browser, database: file, profile: '', blocked: false }];
    } catch (error) {
      if (isBlocked(error)) return [blockedOne(browser, file)];
    }
  }
  return [];
}

function found(): Found[] {
  return browsers.flatMap((browser) =>
    browser.kind === 'chromium'
      ? chromiumProfiles(browser)
      : browser.kind === 'firefox'
        ? firefoxProfiles(browser)
        : safariProfiles(browser),
  );
}

/** The browsers on this computer with cookies to bring over, one entry for each profile, those this app may read
 *  first. */
export function cookieSources(): CookieSource[] {
  const all = found();
  const sources = all.map((each) => ({
    id: each.id,
    browser: each.browser.name,
    // A profile is named only where the browser has more than one.
    profile: all.filter((other) => other.browser === each.browser).length > 1 ? each.profile : null,
    blocked: each.blocked,
  }));
  return [...sources.filter((each) => !each.blocked), ...sources.filter((each) => each.blocked)];
}

const run = (program: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(program, args, { maxBuffer: 256 * 1024 * 1024 }, (error, out) => (error ? reject(error) : resolve(out))),
  );

/** Rows of a query on a copy of a cookie database (with its journal), as the system's sqlite3 reads them. */
async function query(database: string, sql: string): Promise<Record<string, unknown>[]> {
  const folder = mkdtempSync(path.join(tmpdir(), 'murmello-cookies-'));
  try {
    const copy = path.join(folder, 'cookies.db');
    copyFileSync(database, copy);
    for (const end of ['-wal', '-shm']) if (existsSync(database + end)) copyFileSync(database + end, copy + end);
    const out = await run('/usr/bin/sqlite3', ['-readonly', '-json', copy, sql]);
    return out.trim() ? (JSON.parse(out) as Record<string, unknown>[]) : [];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** A cookie as Safari keeps it. */
interface SafariCookie {
  host: string;
  name: string;
  value: string;
  path: string;
  /** In seconds from 1970. */
  expires: number;
  secure: boolean;
  httpOnly: boolean;
}

/** Safari's seconds count from 2001. */
const FROM_2001 = 978_307_200;

/**
 * Safari's cookies file (`Cookies.binarycookies`): `cook`, the number of its pages and each page's size (big-endian),
 * then the pages. A page: its mark, its cookies' count and each one's place in it (little-endian). A cookie: its size,
 * its flags (1 secure, 4 HTTP only), where its host, name, path and value start in it (each ended by a zero), and its
 * expiry, in seconds from 2001. A file that isn't one throws.
 */
export function safariCookies(data: Buffer): SafariCookie[] {
  if (data.subarray(0, 4).toString('latin1') !== 'cook') throw new Error('not a cookies file');
  const pages = data.readUInt32BE(4);
  let start = 8 + pages * 4;
  const cookies: SafariCookie[] = [];
  for (let at = 0; at < pages; at++) {
    const size = data.readUInt32BE(8 + at * 4);
    const page = data.subarray(start, start + size);
    start += size;
    const count = page.readUInt32LE(4);
    for (let each = 0; each < count; each++) {
      const offset = page.readUInt32LE(8 + each * 4);
      const record = page.subarray(offset, offset + page.readUInt32LE(offset));
      const text = (field: number) => {
        const begin = record.readUInt32LE(field);
        const end = record.indexOf(0, begin);
        return record.subarray(begin, end < 0 ? record.length : end).toString('utf8');
      };
      const flags = record.readUInt32LE(8);
      cookies.push({
        host: text(16),
        name: text(20),
        path: text(24) || '/',
        value: text(28),
        expires: record.readDoubleLE(40) + FROM_2001,
        secure: (flags & 1) !== 0,
        httpOnly: (flags & 4) !== 0,
      });
    }
  }
  return cookies;
}

/** A cookie's host without the dot that shares it with the host's subdomains. */
const hostOf = (host: string) => host.replace(/^\./, '');

/** The second-level names a country's domains are sold under (`example.co.uk`). */
const underCountry = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or', 'go']);

/** The site a cookie's host belongs to, as the person knows it: `accounts.google.com` is google.com. An address or a
 *  one-word host is its own. */
export function siteOf(host: string): string {
  const name = hostOf(host).toLowerCase();
  if (/^[\d.]+$/.test(name) || name.includes(':')) return name;
  const labels = name.split('.');
  const country = labels.length > 2 && labels.at(-1)?.length === 2 && underCountry.has(labels.at(-2) ?? '');
  return labels.slice(country ? -3 : -2).join('.');
}

/** The sites a browser's profile has cookies for, the most first. */
export async function cookieSites(id: unknown): Promise<Outcome<CookieSite[]>> {
  const source = found().find((each) => each.id === id);
  if (!source) return { failed: 'cookies_source_missing' };
  if (source.blocked) return { failed: 'cookies_blocked' };
  const column = source.browser.kind === 'chromium' ? 'host_key' : 'host';
  const table = source.browser.kind === 'chromium' ? 'cookies' : 'moz_cookies';
  try {
    const rows =
      source.browser.kind === 'safari'
        ? safariCookies(readFileSync(source.database)).map((cookie) => ({ host: cookie.host, n: 1 }))
        : await query(source.database, `SELECT ${column} AS host, COUNT(*) AS n FROM ${table} GROUP BY ${column}`);
    const sites = new Map<string, number>();
    for (const row of rows) {
      const site = siteOf(String(row.host ?? ''));
      if (site) sites.set(site, (sites.get(site) ?? 0) + Number(row.n ?? 0));
    }
    return {
      done: [...sites].map(([site, cookies]) => ({ site, cookies })).sort((a, b) => b.cookies - a.cookies),
    };
  } catch (error) {
    return { failed: isBlocked(error) ? 'cookies_blocked' : 'cookies_unreadable' };
  }
}

/** Chromium's key for its cookies, from the login keychain: macOS asks the person to share it. */
async function chromiumKey(browser: Chromium): Promise<Buffer | null> {
  try {
    const secret = (await run('/usr/bin/security', ['find-generic-password', '-w', '-s', browser.keychain])).trim();
    return secret ? pbkdf2Sync(secret, 'saltysalt', 1003, 16, 'sha1') : null;
  } catch {
    return null;
  }
}

/** A Chromium cookie's value: plain, or encrypted (`v10`) with the browser's key. A database of version 24 or later
 *  puts a hash of the cookie's host before the value. */
function chromiumValue(plain: string, encrypted: string, key: Buffer, hashed: boolean): string | null {
  if (!encrypted) return plain;
  const bytes = Buffer.from(encrypted, 'hex');
  if (bytes.subarray(0, 3).toString() !== 'v10') return null;
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '));
    const value = Buffer.concat([decipher.update(bytes.subarray(3)), decipher.final()]);
    return (hashed ? value.subarray(32) : value).toString('utf8');
  } catch {
    return null;
  }
}

const sameSites = ['no_restriction', 'lax', 'strict'] as const;
/** Chromium's times count microseconds from 1601. */
const fromChromium = (micro: number) => micro / 1_000_000 - 11_644_473_600;

/** Brings the cookies of the sites chosen over from a browser's profile into `into`, the Web tabs' store. The count
 *  brought over, or why none were: `cookies_source_missing`, `cookies_unreadable`, `cookies_blocked` (macOS keeps
 *  the browser's data from this app), `cookies_key_refused` (the person didn't let the keychain share the browser's
 *  key). */
export async function importCookies(id: unknown, chosen: unknown, into: Session): Promise<Outcome<number>> {
  const source = found().find((each) => each.id === id);
  if (!source) return { failed: 'cookies_source_missing' };
  if (source.blocked) return { failed: 'cookies_blocked' };
  const sites = new Set(Array.isArray(chosen) ? chosen.filter((each): each is string => typeof each === 'string') : []);
  if (!sites.size) return { done: 0 };
  let cookies: CookiesSetDetails[] = [];
  const now = Date.now() / 1000;
  try {
    if (source.browser.kind === 'chromium') {
      const key = await chromiumKey(source.browser);
      if (!key) return { failed: 'cookies_key_refused' };
      const version = Number(
        (await query(source.database, "SELECT value FROM meta WHERE key = 'version'"))[0]?.value ?? 0,
      );
      const rows = await query(
        source.database,
        'SELECT host_key, name, value, hex(encrypted_value) AS encrypted, path, expires_utc, is_secure, is_httponly, samesite, has_expires FROM cookies',
      );
      cookies = rows.flatMap((row) => {
        const host = String(row.host_key ?? '');
        if (!sites.has(siteOf(host))) return [];
        const value = chromiumValue(String(row.value ?? ''), String(row.encrypted ?? ''), key, version >= 24);
        if (value === null) return [];
        const expires = Number(row.has_expires) ? fromChromium(Number(row.expires_utc)) : undefined;
        return [
          made(
            host,
            String(row.name),
            value,
            String(row.path || '/'),
            Boolean(Number(row.is_secure)),
            Boolean(Number(row.is_httponly)),
            Number(row.samesite),
            expires,
          ),
        ];
      });
    } else if (source.browser.kind === 'safari') {
      cookies = safariCookies(readFileSync(source.database)).flatMap((cookie) =>
        sites.has(siteOf(cookie.host))
          ? [
              made(
                cookie.host,
                cookie.name,
                cookie.value,
                cookie.path,
                cookie.secure,
                cookie.httpOnly,
                -1,
                cookie.expires,
              ),
            ]
          : [],
      );
    } else {
      const rows = await query(
        source.database,
        'SELECT host, name, value, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies',
      );
      cookies = rows.flatMap((row) => {
        const host = String(row.host ?? '');
        if (!sites.has(siteOf(host))) return [];
        // Firefox counted its expiries in seconds, and counts them in milliseconds since version 136.
        const expiry = Number(row.expiry);
        const expires = expiry > 1e11 ? expiry / 1000 : expiry;
        return [
          made(
            host,
            String(row.name),
            String(row.value ?? ''),
            String(row.path || '/'),
            Boolean(Number(row.isSecure)),
            Boolean(Number(row.isHttpOnly)),
            Number(row.sameSite),
            expires,
          ),
        ];
      });
    }
  } catch (error) {
    return { failed: isBlocked(error) ? 'cookies_blocked' : 'cookies_unreadable' };
  }
  let brought = 0;
  for (const cookie of cookies) {
    if (cookie.expirationDate !== undefined && cookie.expirationDate < now) continue;
    try {
      await into.cookies.set(cookie);
      brought += 1;
    } catch {
      // One the store won't take (a name or path it refuses): the rest still come over.
    }
  }
  await into.cookies.flushStore().catch(() => undefined);
  return { done: brought };
}

/** A cookie as the store takes it: one for a host and its subdomains (a host starting with a dot) keeps its domain;
 *  one for its host alone has none, so the store keeps it to that host. */
function made(
  host: string,
  name: string,
  value: string,
  where: string,
  secure: boolean,
  httpOnly: boolean,
  sameSite: number,
  expires: number | undefined,
): CookiesSetDetails {
  const site = sameSites[sameSite] ?? 'unspecified';
  return {
    url: `${secure ? 'https' : 'http'}://${hostOf(host)}${where}`,
    name,
    value,
    path: where,
    secure: secure || site === 'no_restriction',
    httpOnly,
    sameSite: site,
    ...(host.startsWith('.') ? { domain: host } : {}),
    ...(expires !== undefined ? { expirationDate: expires } : {}),
  };
}
