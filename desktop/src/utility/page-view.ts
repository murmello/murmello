import { PICK_SCRIPT, PICKING_CURSOR, type Picked, pickedFrom } from './pick-element.ts';

/** A Web tab's page: a `<webview>` of the app's window (`shell/web.ts` guards it as it is attached), on the store of
 *  cookies every agent's Web tab shares. Made through `pageViews.make`, which a test stands in for.
 *
 *  A `<webview>` taken out of the window loses its page, and loads it again when it is put back. So each page lives
 *  in one layer over the window for as long as its tab is open, and is laid over its tab's room while that room is on
 *  screen (`place`): the tab's pane can go (another agent shown, the tab moved to the other island) and come back to
 *  find the page as it was. */

export interface PageHeard {
  /** The page shown is now at `url`: a link, a redirect, its history, or its own script. */
  moved(url: string): void;
  loading(on: boolean): void;
  /** The page didn't load, and why in the browser's words. */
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
  /** The page's address, once it has one. */
  url(): string | null;
  /** Its web contents' id, by which the shell names it; null until it is attached. */
  id(): number | null;
  /** Lets the person pick an element on the page: the one clicked, or null for Escape, `stopPicking`, or the page
   *  going elsewhere meanwhile. */
  pick(): Promise<Picked | null>;
  stopPicking(): void;
  /** Lays the page over `room`, its tab's place for it, and keeps it there as `room` moves or changes size: hidden
   *  whenever `room` is off the screen, and with null. */
  place(room: HTMLElement | null): void;
  dispose(): void;
}

/** How long a new page's loading has to stay quiet before it shows (a page loads in waves: itself, then its frames
 *  and redirects), and the longest it stays unseen from its first load. */
const SETTLE = 200;
const LONGEST = 2000;

/** The layer the pages live in: over the window's content, under what floats over it (a drop's hints, menus, names
 *  on rest, toasts). A drag in the window hides the pages, so the places it can drop on show. */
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

/** The elements around `room` that clip what is in them: the page is cut to them as `room` is. */
function clippers(room: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let at = room.parentElement; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') found.push(at);
  }
  return found;
}

/** The webview's own calls, available once it is attached to the window. */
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

function webview(heard: PageHeard): PageView {
  const element = document.createElement('webview') as Webview;
  element.setAttribute('partition', 'persist:agent-web');
  // A new window the page asks for is the shell's to answer (`guardWebviews`): it opens in this tab, never in a
  // window of its own. Without the attribute a page opens nothing that way, and its `target="_blank"` links are dead.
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
  element.addEventListener('did-start-loading', () => heard.loading(true));
  element.addEventListener('did-stop-loading', () => heard.loading(false));
  element.addEventListener('did-fail-load', (event) => {
    const failed = event as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean };
    if (failed.isMainFrame) heard.failed(failed.errorCode, failed.errorDescription);
  });
  pagesLayer().append(element);

  // A new page shows once its loading has gone quiet and the page has had a moment to draw what it loaded, and fades
  // in: never as the blank box it is before, a site's own loading skeleton, or a frame of it still coming. Each wave
  // of loading starts the wait over. A page that keeps loading shows as it is after a while; a page shown again later
  // (another agent's, then this one's) shows at once.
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
  /** Where the page was last laid, so an unchanged place writes nothing. */
  let laid = '';
  const hide = () => {
    if (laid === 'hidden') return;
    laid = 'hidden';
    if (element.contains(document.activeElement) || document.activeElement === element) element.blur();
    element.classList.remove('shown');
  };
  // Every frame while it has a room: a room moves with no change of its own size (the sidebar closed, an island
  // resized beside it, a pane opened next to it), which nothing but looking sees.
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
        // A page that goes elsewhere takes its picking with it, and never answers.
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
