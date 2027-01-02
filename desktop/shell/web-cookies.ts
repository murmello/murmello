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
  folder: string;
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

const safariFiles = () => [
  path.join(homedir(), 'Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies'),
  path.join(homedir(), 'Library/Cookies/Cookies.binarycookies'),
];

const support = () => path.join(homedir(), 'Library', 'Application Support');

interface Found {
  id: string;
  browser: Browser;
  database: string;
  profile: string;
  blocked: boolean;
}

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
  } catch {}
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

export function cookieSources(): CookieSource[] {
  const all = found();
  const sources = all.map((each) => ({
    id: each.id,
    browser: each.browser.name,
    profile: all.filter((other) => other.browser === each.browser).length > 1 ? each.profile : null,
    blocked: each.blocked,
  }));
  return [...sources.filter((each) => !each.blocked), ...sources.filter((each) => each.blocked)];
}

const run = (program: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(program, args, { maxBuffer: 256 * 1024 * 1024 }, (error, out) => (error ? reject(error) : resolve(out))),
  );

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

interface SafariCookie {
  host: string;
  name: string;
  value: string;
  path: string;
  expires: number;
  secure: boolean;
  httpOnly: boolean;
}

const FROM_2001 = 978_307_200;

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

const hostOf = (host: string) => host.replace(/^\./, '');

const underCountry = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or', 'go']);

export function siteOf(host: string): string {
  const name = hostOf(host).toLowerCase();
  if (/^[\d.]+$/.test(name) || name.includes(':')) return name;
  const labels = name.split('.');
  const country = labels.length > 2 && labels.at(-1)?.length === 2 && underCountry.has(labels.at(-2) ?? '');
  return labels.slice(country ? -3 : -2).join('.');
}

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

async function chromiumKey(browser: Chromium): Promise<Buffer | null> {
  try {
    const secret = (await run('/usr/bin/security', ['find-generic-password', '-w', '-s', browser.keychain])).trim();
    return secret ? pbkdf2Sync(secret, 'saltysalt', 1003, 16, 'sha1') : null;
  } catch {
    return null;
  }
}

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
const fromChromium = (micro: number) => micro / 1_000_000 - 11_644_473_600;

export async function importCookies(id: unknown, chosen: unknown, into: Session[]): Promise<Outcome<number>> {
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
      await Promise.all(into.map((store) => store.cookies.set(cookie)));
      brought += 1;
    } catch {}
  }
  await Promise.all(into.map((store) => store.cookies.flushStore().catch(() => undefined)));
  return { done: brought };
}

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
