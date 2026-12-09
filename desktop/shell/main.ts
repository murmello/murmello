/**
 * The app's main process: its window, which shows the interface (its build, or in a run from the sources its dev
 * server), the few things the page asks of this computer (`bridge.ts`), and this computer's engine (`engine.ts`), a
 * program of its own that the app finds, or starts through the engine's own command, as the app starts.
 */

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  protocol,
  screen,
  session,
  shell,
  systemPreferences,
} from 'electron';
import { type Appearance, type Command, channel, type Outcome, type Tracker, type WindowState } from './bridge.ts';
import { Dictation } from './dictation.ts';
import { findApp, installed, openIn } from './editors.ts';
import { Engine, serveEngines } from './engine.ts';
import { branches, fromHome, repository, toHome } from './folders.ts';
import { connectGitHub, gitHubState } from './github.ts';
import { Issues } from './issues.ts';
import { Machines } from './machines.ts';
import { installMenu, menuReaches } from './menu.ts';
import { Pairing } from './pairing.ts';
import { Copies } from './viewer.ts';
import { capturePage, clearWebData, guardWebviews, pageTitle, webSession } from './web.ts';
import { cookieSites, cookieSources, importCookies } from './web-cookies.ts';
import { type Place, placeFile, placeOn } from './window-place.ts';

/** What a run from the sources is told by its environment; a packaged app reads none of it. */
const sources: NodeJS.ProcessEnv = app.isPackaged ? {} : process.env;

const here = path.dirname(fileURLToPath(import.meta.url));
const uiRoot = path.join(here, '..', 'ui');
const APP_ORIGIN = 'app://murmello';
const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};
const devOrigin = sources.MURMELLO_UI_URL ? originOf(sources.MURMELLO_UI_URL) : null;
const uiOrigin = devOrigin ?? APP_ORIGIN;

// Each checkout's run from the sources keeps its own data and its own lock, so two of them can run side by side.
if (devOrigin)
  app.setPath(
    'userData',
    path.join(app.getPath('appData'), 'Murmello Dev', sources.MURMELLO_DEV_CHECKOUT ?? 'sources'),
  );
else app.setPath('userData', path.join(app.getPath('appData'), 'Murmello', 'App'));

/** The checkout this run is from, when it is a run from the sources. */
const checkout = path.join(here, '..', '..', '..');
/** The engine's own repository, as a run from the sources finds it: checked out beside this one
 *  (`MURMELLO_ENGINE_CHECKOUT` names another folder). Its builds are the engine such a run uses. */
const engineCheckout = sources.MURMELLO_ENGINE_CHECKOUT ?? path.join(checkout, '..', 'murmello-engine');
/** Where the engine is installed for the person, as its own installer lays it out. */
const engineHome = path.join(homedir(), '.murmello');
/** The command that operates this computer's engine (`murmello engine …`). The packaged app's is the one installed
 *  for the person. A run from the sources has the build in the engine's checkout (`MURMELLO_ENGINE_BIN` names
 *  another), and never looks at an installed engine. */
const engineCommand = app.isPackaged
  ? path.join(engineHome, 'bin', 'murmello')
  : (sources.MURMELLO_ENGINE_BIN ?? path.join(engineCheckout, 'engine', 'target', 'debug', 'murmello-engine'));
/** The engine's release the app carries: packaged with it, else one built in the engine's checkout (its
 *  `engine/release/package.mjs`; `MURMELLO_ENGINE_RELEASE` names another), which may not be there. It is what is
 *  installed on a machine reached over SSH, and on this one by the packaged app. */
const engineRelease = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : (sources.MURMELLO_ENGINE_RELEASE ?? path.join(engineCheckout, 'engine', 'release', 'dist'));

/** The name this machine goes by until the person gives it one: the Mac's own name, else its host name. */
function thisMachineName(): string {
  if (process.platform === 'darwin') {
    try {
      const named = execFileSync('/usr/sbin/scutil', ['--get', 'ComputerName'], { encoding: 'utf8' }).trim();
      if (named) return named;
    } catch {
      // No name set: the host name stands.
    }
  }
  return hostname().replace(/\.local$/, '');
}

/** The dictation helper (`native/dictation`): packaged with the app, else the repository's build. */
const dictationProgram = app.isPackaged
  ? path.join(process.resourcesPath, 'dictation', 'murmello-dictation')
  : path.join(here, '..', 'native', 'murmello-dictation');

/** Where this computer's engine keeps its data. The packaged app's engine keeps it in its own folder, where it would
 *  without the app. A run from the sources gives its engine a folder apart (`MURMELLO_ENGINE_DATA` names another),
 *  so its agents are never an installed engine's. */
const engineData = app.isPackaged
  ? path.join(engineHome, 'data')
  : (sources.MURMELLO_ENGINE_DATA ??
    path.join(app.getPath('appData'), devOrigin ? 'Murmello Dev' : 'Murmello', 'Engine'));
/** What the engine's command is run in. The packaged app's engine is the person's own, so nothing the app happened to
 *  be started with moves it; a run from the sources names its data folder. */
const engineEnvironment: NodeJS.ProcessEnv = app.isPackaged
  ? Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('MURMELLO_')))
  : { ...process.env, MURMELLO_ENGINE_DATA: engineData };

/** The page may load itself and nothing else, and connect to itself and to the engine on this computer's loopback.
 *  Styles written on an element are allowed, as the terminal's drawing needs them; glyphs are `data:` images. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*",
  // The agent's visuals, each a page of its own served by the shell (`murmello-widget:`), with its own narrower policy.
  'frame-src murmello-widget:',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The window's ground in each theme (`--ground` in the interface), so a window never opens white before its page. */
const GROUND = { light: '#EDEEF0', dark: '#090909' } as const;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'murmello-widget', privileges: { standard: true, secure: true } },
]);

/** The agent's visuals the page has drawn, by id: each served at `murmello-widget://w/<id>` as a page of its own, so it
 *  carries its own policy rather than the app's (a frame written inline would take the app's, which runs no outside
 *  script). The page gives the whole page; the newest few hundred are kept. */
const widgets = new Map<string, string>();
const WIDGETS_KEPT = 300;
/** What a widget may load: scripts from a few public libraries' hosts, fonts from Google's; nothing else. */
const WIDGET_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://esm.sh",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  'img-src data: blob:',
  'connect-src https://cdn.jsdelivr.net https://esm.sh https://unpkg.com',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

function serveWidgets(): void {
  ipcMain.handle(channel.widgetsPut, (event, page: unknown) => {
    if (!fromInterface(event) || typeof page !== 'string' || page.length > 1_000_000) return null;
    const id = randomUUID();
    widgets.set(id, page);
    for (const old of widgets.keys()) {
      if (widgets.size <= WIDGETS_KEPT) break;
      widgets.delete(old);
    }
    return `murmello-widget://w/${id}`;
  });
  protocol.handle('murmello-widget', (request) => {
    const page = widgets.get(new URL(request.url).pathname.slice(1));
    if (page === undefined) return new Response(null, { status: 404 });
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': WIDGET_POLICY,
        'x-content-type-options': 'nosniff',
      },
    });
  });
}

/** A file of the build for a request, or null when the request names nothing inside it. */
function buildFile(requested: string): string | null {
  const url = new URL(requested);
  if (url.host !== 'murmello') return null;
  const relative = decodeURIComponent(url.pathname);
  const file = path.normalize(path.join(uiRoot, relative === '/' ? 'index.html' : relative));
  return file.startsWith(uiRoot + path.sep) ? file : null;
}

function serveBuild(): void {
  protocol.handle('app', async (request) => {
    const file = buildFile(request.url);
    if (!file) return new Response(null, { status: 404 });
    try {
      const found = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(found.headers);
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(found.body, { status: found.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

const isAppearance = (value: unknown): value is Appearance =>
  value === 'system' || value === 'light' || value === 'dark';

/** Where the shell remembers the theme the page was last in, so the next window opens on the right ground. The page
 *  keeps the choice itself; this is only the shell's note of it. */
const appearanceNote = () => path.join(app.getPath('userData'), 'appearance');

function notedAppearance(): Appearance {
  try {
    const noted = readFileSync(appearanceNote(), 'utf8').trim();
    return isAppearance(noted) ? noted : 'system';
  } catch {
    return 'system';
  }
}

function noteAppearance(appearance: Appearance): void {
  try {
    writeFileSync(appearanceNote(), appearance);
  } catch {
    // Not remembered: the next window opens on the system's theme until the page says otherwise.
  }
}

/** Only the interface's own page may call the shell. */
function fromInterface(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  const frame = event.senderFrame;
  return frame !== null && originOf(frame.url) === uiOrigin;
}

const appWindows = () => BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());

/** The window's size and place, kept between runs. */
const keptPlace = () => placeFile(path.join(app.getPath('userData'), 'window.json'));
const WINDOW = { width: 1440, height: 900, least: { width: 900, height: 640 } } as const;
/** How tall the band along the window's top is, in points: its corner, the sidebar's top and the page's top bar
 *  (`--bar` in the page's `design/tokens.css`, the same number). */
const BAR = 36;

/** Keeps where the window is as it moves and is sized, a moment after it settles, and as it closes. */
function keepPlace(window: BrowserWindow): void {
  let later: NodeJS.Timeout | undefined;
  const note = () => {
    if (window.isDestroyed() || window.isFullScreen() || window.isMinimized()) return;
    const { x, y, width, height } = window.getNormalBounds();
    keptPlace().write({ x, y, width, height, zoomed: window.isMaximized() } satisfies Place);
  };
  const soon = () => {
    clearTimeout(later);
    later = setTimeout(note, 400);
  };
  for (const happening of ['resize', 'move', 'maximize', 'unmaximize'] as const) window.on(happening as 'resize', soon);
  window.on('close', () => {
    clearTimeout(later);
    note();
  });
}

function stateOf(window: BrowserWindow): WindowState {
  return { fullScreen: window.isFullScreen(), focused: window.isFocused() };
}

/** Commands asked of a window before its page listens, sent once it has loaded. */
function tell(window: BrowserWindow, command: Command): void {
  const send = () => window.webContents.send(channel.command, command);
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send);
  else send();
}

function createWindow(): BrowserWindow {
  const mac = process.platform === 'darwin';
  const place = placeOn(
    keptPlace().read(),
    screen.getAllDisplays().map((display) => display.workArea),
    WINDOW.least,
  );
  const window = new BrowserWindow({
    ...(place
      ? { x: place.x, y: place.y, width: place.width, height: place.height }
      : { width: WINDOW.width, height: WINDOW.height }),
    minWidth: WINDOW.least.width,
    minHeight: WINDOW.least.height,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? GROUND.dark : GROUND.light,
    // No title bar: the interface draws its own corner. The traffic lights sit in it, level with the sidebar's button:
    // 8 in from the islands' edge and a pixel above the middle of the band along the window's top (`BAR` high), with
    // the gap around the islands (`--gap`, 6) before both. They are 14 tall, so their top is 2 above the band's half.
    titleBarStyle: mac ? 'hiddenInset' : 'hidden',
    ...(mac
      ? { trafficLightPosition: { x: 14, y: BAR / 2 - 2 } }
      : {
          titleBarOverlay: {
            height: BAR,
            color: '#00000000',
            symbolColor: nativeTheme.shouldUseDarkColors ? '#EDEDED' : '#1A1B1E',
          },
        }),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // The Web tab's pages (`web.ts`), each guarded as it is attached.
      webviewTag: true,
      spellcheck: true,
    },
  });
  guardWebviews(window.webContents);
  // Three fingers swept on a trackpad go back and forward, as in Safari (two fingers are the page's to read).
  window.on('swipe', (_event, direction) => {
    if (direction === 'right' || direction === 'left') tell(window, direction === 'right' ? 'back' : 'forward');
  });
  if (place?.zoomed) window.maximize();
  keepPlace(window);
  // Shown once its first frame is drawn, so the window never appears empty.
  window.once('ready-to-show', () => window.show());

  const contents = window.webContents;
  // A link never opens inside the app's window or in a new one of the app's: it goes to the person's browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (originOf(url) !== uiOrigin) event.preventDefault();
  });
  const changed = () => {
    if (!window.isDestroyed()) contents.send(channel.windowStateChanged, stateOf(window));
  };
  for (const happening of ['enter-full-screen', 'leave-full-screen', 'focus', 'blur'] as const)
    window.on(happening as 'focus', changed);

  void window.loadURL(devOrigin ? `${devOrigin}/` : `${APP_ORIGIN}/`);
  return window;
}

function openWindow(): BrowserWindow {
  const [window] = appWindows();
  if (!window) return createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  return window;
}

/**
 * The issue trackers' handlers: the page names a tracker and a query, and gets lists; the keys stay here. `changed` is
 * told when a tracker was connected or disconnected.
 */
function serveIssues(issues: Issues, changed: () => void): void {
  const tracker = (value: unknown): Tracker | null => (value === 'linear' || value === 'jira' ? value : null);
  const text = (value: unknown, most = 200) => (typeof value === 'string' ? value.slice(0, most) : '');
  const refused = { failed: 'issues_failed' } as const;
  ipcMain.handle(channel.githubState, (event) => (fromInterface(event) ? gitHubState() : null));
  ipcMain.handle(channel.githubConnect, (event, token: unknown) =>
    fromInterface(event) && typeof token === 'string' ? connectGitHub(token.slice(0, 500)) : refused,
  );
  ipcMain.handle(channel.issuesConnections, (event) => (fromInterface(event) ? issues.connections() : null));
  ipcMain.handle(channel.issuesConnect, async (event, which: unknown, fields: unknown) => {
    const named = tracker(which);
    if (!fromInterface(event) || !named || !fields || typeof fields !== 'object') return refused;
    const given = Object.fromEntries(
      Object.entries(fields as Record<string, unknown>).map(([key, value]) => [key, text(value, 2000)]),
    );
    const outcome = await issues.connect(named, given);
    if ('done' in outcome) changed();
    return outcome;
  });
  ipcMain.handle(channel.issuesDisconnect, (event, which: unknown) => {
    const named = tracker(which);
    if (!fromInterface(event) || !named) return issues.connections();
    const left = issues.disconnect(named);
    changed();
    return left;
  });
  ipcMain.handle(channel.issuesScopes, (event, which: unknown, words: unknown) => {
    const named = tracker(which);
    return fromInterface(event) && named ? issues.scopes(named, text(words)) : refused;
  });
  ipcMain.handle(channel.issuesList, (event, query: unknown) => {
    const asked = (query ?? {}) as Record<string, unknown>;
    const named = tracker(asked.tracker);
    const scope = text(asked.scope);
    if (!fromInterface(event) || !named || !scope) return refused;
    return issues.list({
      tracker: named,
      scope,
      mine: asked.mine === true,
      current: asked.current === true,
      text: text(asked.text),
    });
  });
  ipcMain.handle(channel.issuesDetail, (event, which: unknown, id: unknown) => {
    const named = tracker(which);
    const issue = text(id);
    return fromInterface(event) && named && issue ? issues.detail(named, issue) : refused;
  });
}

/** Dictation's handlers: the page starts one, hands over the microphone's sound, and is told what is heard in it. */
function serveDictation(): Dictation {
  // The app may hear the microphone once the person allowed it; macOS asks them the first time.
  const allowed = async () =>
    systemPreferences.getMediaAccessStatus('microphone') === 'granted' ||
    (await systemPreferences.askForMediaAccess('microphone'));
  const dictation = new Dictation(dictationProgram, allowed);
  ipcMain.handle(channel.dictationStart, (event) => {
    if (!fromInterface(event)) return { failed: 'dictation_unsupported' };
    const page = event.sender;
    return dictation.start((heard) => {
      if (!page.isDestroyed()) page.send(channel.dictationEvent, heard);
    });
  });
  ipcMain.on(channel.dictationSound, (event, session: unknown, samples: unknown) => {
    if (fromInterface(event)) dictation.sound(session, samples);
  });
  ipcMain.on(channel.dictationFinish, (event, session: unknown) => {
    if (fromInterface(event)) dictation.finish(session);
  });
  ipcMain.on(channel.dictationCancel, (event, session: unknown) => {
    if (fromInterface(event)) dictation.cancel(session);
  });
  return dictation;
}

function serve(machines: Machines, pairing: Pairing, copies: Copies): void {
  const home = app.getPath('home');
  // One of an agent's files in the system's viewer: the file itself on this computer, a copy brought from another
  // machine's engine. Only looked at there: the viewer runs nothing a file holds.
  ipcMain.handle(channel.filesView, async (event, asked: unknown): Promise<Outcome<'viewer' | 'folder'>> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const { machine, agent, path: file } = (asked ?? {}) as Record<string, unknown>;
    if (!fromInterface(event) || !window || typeof machine !== 'string' || typeof file !== 'string' || !file)
      return { failed: 'files_path_invalid' };
    let shown: string;
    if (machine === 'this') {
      shown = path.resolve(fromHome(file, home));
      if (!statSync(shown, { throwIfNoEntry: false })?.isFile()) return { failed: 'file_not_found' };
    } else {
      const url = machines.list().find((each) => each.id === machine)?.url;
      const token = url ? machines.tokenFor(url) : null;
      if (!url || !token || typeof agent !== 'string') return { failed: 'machine_unreachable' };
      const brought = await copies.bring({ url, token }, { machine, agent, path: file }, (part) => {
        if (!event.sender.isDestroyed()) event.sender.send(channel.filesArriving, { machine, agent, path: file, part });
      });
      if ('failed' in brought) return brought;
      shown = brought.done;
    }
    if (window.isDestroyed()) return { failed: 'view_ended' };
    if (process.platform !== 'darwin') {
      shell.showItemInFolder(shown);
      return { done: 'folder' };
    }
    window.previewFile(shown);
    return { done: 'viewer' };
  });
  ipcMain.on(channel.filesEnd, (event) => {
    if (fromInterface(event)) copies.end();
  });
  ipcMain.handle(channel.pairingStart, (event) =>
    fromInterface(event) ? pairing.start() : { failed: 'pairing_failed' },
  );
  ipcMain.on(channel.pairingEnd, (event) => {
    if (fromInterface(event)) pairing.end();
  });
  ipcMain.on(channel.pairingCopy, (event) => {
    const code = fromInterface(event) ? pairing.code() : null;
    if (code) clipboard.writeText(code);
  });
  // System Settings, at Sharing: whether this Mac takes SSH is the person's to switch there.
  ipcMain.on(channel.pairingSharing, (event) => {
    if (fromInterface(event)) void shell.openExternal('x-apple.systempreferences:com.apple.Sharing-Settings.extension');
  });
  ipcMain.handle(channel.machinesList, (event) => (fromInterface(event) ? machines.list() : []));
  machines.onChange((now) => {
    for (const window of appWindows()) window.webContents.send(channel.machinesChanged, now);
  });
  ipcMain.handle(channel.machinesAdd, (event, host: unknown, name: unknown) =>
    fromInterface(event) ? machines.add(host, name) : { failed: 'machine_host_invalid' },
  );
  ipcMain.handle(channel.machinesRename, (event, id: unknown, name: unknown) =>
    fromInterface(event) ? machines.rename(id, name) : { failed: 'machine_not_found' },
  );
  ipcMain.handle(channel.machinesRemove, (event, id: unknown) =>
    fromInterface(event) ? machines.remove(id) : { failed: 'machine_not_found' },
  );
  ipcMain.handle(channel.machinesRetry, (event, id: unknown) => {
    if (fromInterface(event)) machines.retry(id);
  });
  ipcMain.handle(channel.machinesSignIn, (event, id: unknown, password: unknown) =>
    fromInterface(event) ? machines.signIn(id, password) : { failed: 'machine_not_found' },
  );
  ipcMain.handle(channel.machinesKey, (event) =>
    fromInterface(event) ? machines.key() : { failed: 'machine_key_failed' },
  );
  ipcMain.handle(channel.machinesUpdateEngine, (event, id: unknown) =>
    fromInterface(event) ? machines.updateEngine(id) : { failed: 'machine_not_found' },
  );
  ipcMain.handle(channel.editorList, (event) =>
    fromInterface(event) ? installed(findApp).map(({ id, name }) => ({ id, name })) : [],
  );
  ipcMain.handle(channel.editorOpen, (event, editor: unknown, asked: unknown) =>
    fromInterface(event) ? openIn(editor, asked, home, findApp) : { failed: 'editor_missing' },
  );
  ipcMain.handle(channel.foldersRepository, (event, folder: unknown) =>
    fromInterface(event) && typeof folder === 'string' ? repository(folder, home) : null,
  );
  // Only a file the engine keeps as an attachment is drawn: the page never names any other file on the disk this way.
  ipcMain.handle(channel.foldersThumbnail, async (event, written: unknown) => {
    if (!fromInterface(event) || typeof written !== 'string') return null;
    const file = path.resolve(written);
    const attachments = path.join(engineData, 'agents');
    if (!file.startsWith(`${attachments}${path.sep}`) || !file.includes(`${path.sep}attachments${path.sep}`))
      return null;
    try {
      const drawn = await nativeImage.createThumbnailFromPath(file, { width: 160, height: 160 });
      return drawn.isEmpty() ? null : drawn.toDataURL();
    } catch {
      return null;
    }
  });
  ipcMain.handle(channel.foldersBranches, (event, folder: unknown) =>
    fromInterface(event) && typeof folder === 'string' ? branches(folder, home) : { current: null, branches: [] },
  );
  ipcMain.on(channel.showInFolder, (event, written: unknown) => {
    if (fromInterface(event) && typeof written === 'string') shell.showItemInFolder(fromHome(written, home));
  });
  ipcMain.on(channel.openOutside, (event, url: unknown) => {
    if (fromInterface(event) && typeof url === 'string' && /^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  ipcMain.handle(channel.setAppearance, (event, appearance: unknown) => {
    if (!fromInterface(event) || !isAppearance(appearance) || nativeTheme.themeSource === appearance) return;
    nativeTheme.themeSource = appearance;
    noteAppearance(appearance);
  });
  ipcMain.handle(channel.chooseFolder, async (event, start: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!fromInterface(event) || !window) return null;
    const chosen = await dialog.showOpenDialog(window, {
      defaultPath: typeof start === 'string' ? fromHome(start, home) : home,
      buttonLabel: 'Choose',
      properties: ['openDirectory', 'createDirectory'],
    });
    const folder = chosen.canceled ? undefined : chosen.filePaths[0];
    return folder ? toHome(folder, home) : null;
  });
  ipcMain.handle(channel.windowState, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window && fromInterface(event) ? stateOf(window) : { fullScreen: false, focused: true };
  });
  ipcMain.handle(channel.webScreenshot, async (event, page: unknown, part: unknown) => {
    if (!fromInterface(event)) return null;
    const shot = await capturePage(page, part);
    return shot ? shot.buffer.slice(shot.byteOffset, shot.byteOffset + shot.byteLength) : null;
  });
  ipcMain.handle(channel.webSaveScreenshot, async (event, page: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!fromInterface(event) || !window) return { failed: 'page_missing' };
    const shot = await capturePage(page);
    if (!shot) return { failed: 'page_missing' };
    // Named after the page, without what a file's name can't hold.
    const name =
      (pageTitle(page) || 'Page')
        .replace(/[/:\\]+/g, ' ')
        .trim()
        .slice(0, 80) || 'Page';
    const chosen = await dialog.showSaveDialog(window, {
      defaultPath: path.join(app.getPath('downloads'), `${name}.png`),
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (chosen.canceled || !chosen.filePath) return { failed: 'cancelled' };
    writeFileSync(chosen.filePath, shot);
    return { done: chosen.filePath };
  });
  ipcMain.handle(channel.webClearData, (event) => (fromInterface(event) ? clearWebData() : undefined));
  ipcMain.handle(channel.webCookieSources, (event) => (fromInterface(event) ? cookieSources() : []));
  ipcMain.handle(channel.webCookieSites, (event, source: unknown) =>
    fromInterface(event) ? cookieSites(source) : { failed: 'cookies_source_missing' },
  );
  ipcMain.handle(channel.webImportCookies, (event, source: unknown, sites: unknown) =>
    fromInterface(event) ? importCookies(source, sites, webSession()) : { failed: 'cookies_source_missing' },
  );
  // System Settings, at the list of apps that may read every file: the person decides there, this app never does.
  ipcMain.on(channel.webFullDiskAccess, (event) => {
    if (fromInterface(event))
      void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
  });
}

if (!app.requestSingleInstanceLock()) {
  // A second launch brings the first one's window forward instead of opening another app.
  app.quit();
} else {
  app.on('second-instance', () => void openWindow());

  void app.whenReady().then(async () => {
    serveBuild();
    nativeTheme.themeSource = notedAppearance();
    nativeTheme.on('updated', () => {
      for (const window of appWindows())
        window.setBackgroundColor(nativeTheme.shouldUseDarkColors ? GROUND.dark : GROUND.light);
    });
    // The app's own page may hear the microphone, for the reply box's dictation (the page hands its sound to the
    // dictation helper and draws its level); nothing else is granted, and no other page gets even that.
    const ownAudio = (origin: string, permission: string, details: { mediaTypes?: string[] }) =>
      permission === 'media' &&
      originOf(origin) === uiOrigin &&
      (details.mediaTypes ?? []).every((type) => type === 'audio');
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer, details) =>
      answer(
        ownAudio(
          (details as { requestingUrl?: string }).requestingUrl ?? contents.getURL(),
          permission,
          details as { mediaTypes?: string[] },
        ),
      ),
    );
    session.defaultSession.setPermissionCheckHandler(
      (_contents, permission, origin, details) =>
        permission === 'media' &&
        originOf(origin) === uiOrigin &&
        (details as { mediaType?: string }).mediaType !== 'video',
    );

    const engine = new Engine({
      command: engineCommand,
      data: engineData,
      environment: engineEnvironment,
      release: app.isPackaged ? engineRelease : null,
    });
    const machines = new Machines(
      path.join(app.getPath('userData'), 'machines.json'),
      engine,
      engineRelease,
      thisMachineName(),
      path.join(app.getPath('userData'), 'ssh', 'id_ed25519'),
    );
    serveEngines(session.defaultSession, uiOrigin, (url) => machines.tokenFor(url));
    const pairing = new Pairing(
      path.join(app.getPath('userData'), 'pairing'),
      () => machines.list()[0]?.name ?? thisMachineName(),
      () => {
        for (const window of appWindows()) window.webContents.send(channel.pairingPaired);
      },
    );
    const copies = new Copies();
    serve(machines, pairing, copies);
    serveWidgets();
    const dictation = serveDictation();
    const issues = new Issues(path.join(app.getPath('userData'), 'issues.sealed'));
    // The connected trackers' own tools, for the agents on this computer: said to its engine now and at each change.
    const giveTrackers = () => engine.giveToolServers(issues.toolServers());
    serveIssues(issues, giveTrackers);
    giveTrackers();
    app.on('will-quit', () => {
      engine.stop();
      machines.stop();
      pairing.end();
      dictation.stop();
      copies.clear();
    });
    // The window opens at once; the page says the engine is starting until it answers.
    void engine.start();
    machines.start();

    menuReaches({ open: openWindow, tell });
    installMenu();
    app.setAboutPanelOptions({ applicationName: 'Murmello', credits: 'A workspace for coding agents.' });
    // A run from the sources would wear Electron's icon in the Dock; a packaged app carries its own in its bundle.
    if (!app.isPackaged) app.dock?.setIcon(path.join(here, '..', '..', 'assets', 'icon', 'icon.png'));
    createWindow();
    // The Dock icon or the app opened again from Finder: its window.
    app.on('activate', () => void openWindow());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
