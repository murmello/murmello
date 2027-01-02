import { PICK_SCRIPT, PICKING_CURSOR, type Picked, pickedFrom } from './pick-element.ts';

export interface PageHeard {
  moved(url: string): void;
  loading(on: boolean): void;
  failed(code: number, why: string): void;
}

export interface PageView {
  element: HTMLElement;
  load(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  url(): string | null;
  id(): number | null;
  pick(): Promise<Picked | null>;
  stopPicking(): void;
  place(room: HTMLElement | null): void;
  dispose(): void;
}

const SETTLE = 200;
const LONGEST = 2000;

let layer: HTMLDivElement | null = null;
function pagesLayer(): HTMLDivElement {
  if (layer) return layer;
  const made = document.createElement('div');
  made.className = 'web-pages';
  document.body.append(made);
  const dragging = (on: boolean) => () => made.classList.toggle('dragging', on);
  window.addEventListener('dragstart', dragging(true), true);
  window.addEventListener('dragend', dragging(false), true);
  window.addEventListener('drop', dragging(false), true);
  layer = made;
  return made;
}

function clippers(room: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let at = room.parentElement; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') found.push(at);
  }
  return found;
}

interface Webview extends HTMLElement {
  src: string;
  loadURL(url: string): Promise<void>;
  goBack(): void;
  goForward(): void;
  reload(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  getURL(): string;
  getWebContentsId(): number;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  insertCSS(css: string): Promise<string>;
  removeInsertedCSS(key: string): Promise<void>;
}

function webview(heard: PageHeard, partition: string): PageView {
  const element = document.createElement('webview') as Webview;
  element.setAttribute('partition', partition);
  element.setAttribute('allowpopups', '');
  let ready = false;
  const attached = <T>(call: () => T, otherwise: T): T => {
    if (!ready) return otherwise;
    try {
      return call();
    } catch {
      return otherwise;
    }
  };
  element.addEventListener('dom-ready', () => {
    ready = true;
  });
  element.addEventListener('did-navigate', (event) => heard.moved((event as Event & { url: string }).url));
  element.addEventListener('did-navigate-in-page', (event) => {
    const moved = event as Event & { url: string; isMainFrame: boolean };
    if (moved.isMainFrame) heard.moved(moved.url);
  });
  let full = false;
  let leaving: number | undefined;
  const leaveTogether = () => {
    window.clearTimeout(leaving);
    leaving = window.setTimeout(() => {
      if (full || document.fullscreenElement !== element) return;
      void document.exitFullscreen().catch(() => undefined);
      leaveTogether();
    }, 1500);
  };
  element.addEventListener('enter-html-full-screen', () => {
    full = true;
  });
  element.addEventListener('leave-html-full-screen', () => {
    full = false;
    leaveTogether();
  });
  element.addEventListener('fullscreenchange', leaveTogether);
  element.addEventListener('did-start-loading', () => heard.loading(true));
  element.addEventListener('did-stop-loading', () => heard.loading(false));
  element.addEventListener('did-fail-load', (event) => {
    const failed = event as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean };
    if (failed.isMainFrame) heard.failed(failed.errorCode, failed.errorDescription);
  });
  pagesLayer().append(element);

  let painted = false;
  let settling = 0;
  let longest = 0;
  const paint = () => {
    if (painted) return;
    painted = true;
    window.clearTimeout(settling);
    window.clearTimeout(longest);
    element.classList.remove('unpainted');
  };
  const settled = () => {
    if (painted) return;
    window.clearTimeout(settling);
    settling = window.setTimeout(paint, SETTLE);
  };
  element.classList.add('unpainted');
  element.addEventListener('did-start-loading', () => window.clearTimeout(settling));
  element.addEventListener('did-stop-loading', settled);
  element.addEventListener('did-fail-load', settled);

  let room: HTMLElement | null = null;
  let around: HTMLElement[] = [];
  let frame = 0;
  let laid = '';
  const hide = () => {
    if (laid === 'hidden') return;
    laid = 'hidden';
    if (element.contains(document.activeElement) || document.activeElement === element) element.blur();
    element.classList.remove('shown');
  };
  const follow = () => {
    frame = requestAnimationFrame(follow);
    const box = room?.isConnected ? room.getBoundingClientRect() : null;
    if (!box || box.width < 1 || box.height < 1) return hide();
    let top = box.top;
    let right = box.right;
    let bottom = box.bottom;
    let left = box.left;
    for (const each of around) {
      const edge = each.getBoundingClientRect();
      top = Math.max(top, edge.top);
      right = Math.min(right, edge.right);
      bottom = Math.min(bottom, edge.bottom);
      left = Math.max(left, edge.left);
    }
    if (right - left < 1 || bottom - top < 1) return hide();
    const clip = `inset(${top - box.top}px ${box.right - right}px ${box.bottom - bottom}px ${left - box.left}px)`;
    const place = `${box.left},${box.top},${box.width},${box.height},${clip}`;
    if (place === laid) return;
    laid = place;
    Object.assign(element.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      clipPath: clip,
    });
    element.classList.add('shown');
  };

  return {
    element,
    load: (url) => {
      if (!painted && !longest) longest = window.setTimeout(paint, LONGEST);
      if (ready) void element.loadURL(url).catch(() => {});
      else element.src = url;
    },
    back: () => attached(() => element.goBack(), undefined),
    forward: () => attached(() => element.goForward(), undefined),
    reload: () => attached(() => element.reload(), undefined),
    canGoBack: () => attached(() => element.canGoBack(), false),
    canGoForward: () => attached(() => element.canGoForward(), false),
    url: () => attached(() => element.getURL() || null, null),
    id: () => attached(() => element.getWebContentsId(), null),
    pick: () =>
      new Promise<Picked | null>((resolve) => {
        if (!ready) return resolve(null);
        let done = false;
        let cursor: string | null = null;
        const end = (picked: Picked | null) => {
          if (done) return;
          done = true;
          element.removeEventListener('did-navigate', left);
          if (cursor) void element.removeInsertedCSS(cursor).catch(() => {});
          resolve(picked);
        };
        const left = () => end(null);
        element.addEventListener('did-navigate', left);
        element.insertCSS(PICKING_CURSOR).then(
          (key) => {
            if (done) void element.removeInsertedCSS(key).catch(() => {});
            else cursor = key;
          },
          () => {},
        );
        element.executeJavaScript(PICK_SCRIPT, true).then(
          (answer) => end(pickedFrom(answer)),
          () => end(null),
        );
      }),
    stopPicking: () =>
      attached(() => void element.executeJavaScript('window.__murmelloStopPicking?.()').catch(() => {}), undefined),
    place: (to) => {
      cancelAnimationFrame(frame);
      room = to;
      around = to ? clippers(to) : [];
      if (to) follow();
      else hide();
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settling);
      window.clearTimeout(longest);
      room = null;
      element.remove();
    },
  };
}

export const pageViews = { make: webview };
