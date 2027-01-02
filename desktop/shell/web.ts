import { type Session, session, type WebContents, webContents } from 'electron';
import { farSession, farSessions, isFarPartition, type Previews } from './previews.ts';
import type { WebPermissions } from './web-permissions.ts';

const WEB_PARTITION = 'persist:agent-web';

export const webSession = (machine: string, agent: string | null): Session =>
  machine === 'this' ? session.fromPartition(WEB_PARTITION) : farSession(machine, agent);
export const webSessionsOf = (machine: string): Session[] =>
  machine === 'this' ? [session.fromPartition(WEB_PARTITION)] : farSessions(machine);

const TALLEST = 16_000;

function webPage(id: unknown): WebContents | null {
  if (typeof id !== 'number') return null;
  const contents = webContents.fromId(id);
  return contents && !contents.isDestroyed() && contents.getType() === 'webview' ? contents : null;
}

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

export async function capturePage(id: unknown, part?: unknown): Promise<Buffer | null> {
  const page = webPage(id);
  if (!page) return null;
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

export const pageTitle = (id: unknown): string | null => webPage(id)?.getTitle() ?? null;

export async function clearWebData(stores: Session[]): Promise<void> {
  await Promise.all(stores.flatMap((store) => [store.clearStorageData(), store.clearCache()]));
}

const isWeb = (url: string) => /^https?:\/\//i.test(url);

export function guardWebviews(window: WebContents, previews: Previews, permissions: WebPermissions): void {
  window.on('will-attach-webview', (event, preferences, params) => {
    delete preferences.preload;
    preferences.nodeIntegration = false;
    preferences.nodeIntegrationInSubFrames = false;
    preferences.contextIsolation = true;
    preferences.sandbox = true;
    preferences.webSecurity = true;
    preferences.disableHtmlFullscreenWindowResize = true;
    const asked = params.partition ?? '';
    if (!isFarPartition(asked)) params.partition = WEB_PARTITION;
    else if (!previews.isOpen(asked)) return event.preventDefault();
    permissions.guard(session.fromPartition(params.partition ?? WEB_PARTITION));
    if (!isWeb(params.src ?? '') && params.src !== 'about:blank') event.preventDefault();
  });
  window.on('did-attach-webview', (_event, page) => {
    previews.attach(page);
    page.setWindowOpenHandler(({ url }) => {
      if (isWeb(url))
        setImmediate(() => {
          if (!page.isDestroyed()) void page.loadURL(url).catch(() => undefined);
        });
      return { action: 'deny' };
    });
  });
}
