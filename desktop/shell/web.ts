/** A Web tab's `<webview>`: an agent's page from its dev server, which runs on this computer, so its port is this
 *  computer's own and is reached as it is. Each is guarded as it is attached to an app window. */

import { session, type WebContents, webContents } from 'electron';

/** The Web tabs' pages share a store of their own, apart from the app's. */
const WEB_PARTITION = 'persist:agent-web';

/** The Web tabs' store: their cookies, their cache, what their pages keep. */
export const webSession = () => session.fromPartition(WEB_PARTITION);

/** The tallest a whole page is drawn, in CSS pixels: a page that scrolls on and on is cut there. */
const TALLEST = 16_000;

/** A Web tab's page, by its web contents' id: only a `<webview>` on the Web tabs' store, never the app's own window. */
function webPage(id: unknown): WebContents | null {
  if (typeof id !== 'number') return null;
  const contents = webContents.fromId(id);
  return contents && !contents.isDestroyed() && contents.getType() === 'webview' && contents.session === webSession()
    ? contents
    : null;
}

/** A part of a page, in CSS pixels from the top left of all of it (not of the part in view). */
export interface PagePart {
  x: number;
  y: number;
  width: number;
  height: number;
}

const partOf = (part: unknown): PagePart | null => {
  const { x, y, width, height } = (part ?? {}) as Record<string, unknown>;
  const all = [x, y, width, height];
  if (!all.every((each) => typeof each === 'number' && Number.isFinite(each))) return null;
  return (width as number) >= 1 && (height as number) >= 1
    ? { x: Math.max(0, x as number), y: Math.max(0, y as number), width: width as number, height: height as number }
    : null;
};

/** A Web tab's whole page as a PNG, scrolled parts included, as the browser's own tools draw it; with `part`, only
 *  that part of it (a picked element), wherever it is scrolled to. The part in view where those tools can't be reached
 *  (the person has them open). Null for no such page. */
export async function capturePage(id: unknown, part?: unknown): Promise<Buffer | null> {
  const page = webPage(id);
  if (!page) return null;
  // A message carries no part as nothing at all or as null: both ask for all of the page.
  const only = part == null ? null : partOf(part);
  if (part != null && !only) return null;
  const tools = page.debugger;
  const mine = !tools.isAttached();
  try {
    if (mine) tools.attach('1.3');
    const metrics = (await tools.sendCommand('Page.getLayoutMetrics')) as {
      cssContentSize?: { width: number; height: number };
      contentSize: { width: number; height: number };
    };
    const size = metrics.cssContentSize ?? metrics.contentSize;
    const clip = only
      ? {
          x: Math.floor(only.x),
          y: Math.floor(only.y),
          width: Math.ceil(Math.min(only.width, size.width)),
          height: Math.ceil(Math.min(only.height, TALLEST)),
          scale: 1,
        }
      : { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), TALLEST), scale: 1 };
    const shot = (await tools.sendCommand('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip,
    })) as { data: string };
    return Buffer.from(shot.data, 'base64');
  } catch {
    return (await page.capturePage().catch(() => null))?.toPNG() ?? null;
  } finally {
    if (mine && tools.isAttached()) tools.detach();
  }
}

/** The page's title, for naming its screenshot; null for no such page. */
export const pageTitle = (id: unknown): string | null => webPage(id)?.getTitle() ?? null;

/** Empties the Web tabs' store: cookies, cache, and everything their pages kept. */
export async function clearWebData(): Promise<void> {
  const store = webSession();
  await Promise.all([store.clearStorageData(), store.clearCache()]);
}

const isWeb = (url: string) => /^https?:\/\//i.test(url);

/** A Web tab's `<webview>`, as it is attached to an app window: its page on the shared store, with nothing of the app's
 *  (no preload, no Node), sandboxed; and only a page of the web or a blank one. A window its page asks for
 *  (`window.open`, a link with `target="_blank"`) is never made: Electron would make a bare window of the app's for
 *  it. A page of the web asked for that way opens in the tab itself, as in a browser with one tab; anything else
 *  opens nowhere. */
export function guardWebviews(window: WebContents): void {
  window.on('will-attach-webview', (event, preferences, params) => {
    delete preferences.preload;
    preferences.nodeIntegration = false;
    preferences.nodeIntegrationInSubFrames = false;
    preferences.contextIsolation = true;
    preferences.sandbox = true;
    preferences.webSecurity = true;
    params.partition = WEB_PARTITION;
    if (!isWeb(params.src ?? '') && params.src !== 'about:blank') event.preventDefault();
  });
  window.on('did-attach-webview', (_event, page) => {
    page.setWindowOpenHandler(({ url }) => {
      // After this answer, so the page that asked is left to finish what it was doing.
      if (isWeb(url))
        setImmediate(() => {
          if (!page.isDestroyed()) void page.loadURL(url).catch(() => undefined);
        });
      return { action: 'deny' };
    });
  });
}
