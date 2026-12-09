/** What the shell gives the interface, as `window.murmelloShell`. In a browser there is no shell and it is absent, so
 *  the interface asks for it through `shell()` in `src/lib/shell.ts`. */

export type Appearance = 'system' | 'light' | 'dark';

/** Something the app's menu asks the interface to do. The interface's own keys do the same things. */
export type Command =
  | 'toggle-sidebar'
  | 'toggle-utility'
  | 'toggle-info'
  | 'new-agent'
  | 'find'
  | 'settings'
  | 'back'
  | 'forward';

export const commands: readonly Command[] = [
  'toggle-sidebar',
  'toggle-utility',
  'toggle-info',
  'new-agent',
  'find',
  'settings',
  'back',
  'forward',
];

export interface WindowState {
  /** Full screen has no traffic lights, so the window's corner gives their room back. */
  fullScreen: boolean;
  /** Whether this is the window the person is working in. */
  focused: boolean;
}

/** How something the person asked of this computer went: done, with what it answers, or refused with a code. */
export type Outcome<T = null> = { done: T } | { failed: string };

/** A browser's profile on this computer whose cookies can be brought into the Web tabs (`shell/web-cookies.ts`). */
export interface CookieSource {
  id: string;
  browser: string;
  /** Its profile's name, where the browser has more than one. */
  profile: string | null;
  /** macOS keeps the browser's data from this app until the person gives it Full Disk Access. */
  blocked: boolean;
}
/** A site a browser has cookies for, and how many. */
export interface CookieSite {
  site: string;
  cookies: number;
}

/** An issue tracker the person connects with their own keys (`shell/issues.ts`). */
export type Tracker = 'linear' | 'jira';
/** The trackers connected, and as whom; null for one that isn't. */
export interface IssueConnections {
  linear: { name: string } | null;
  jira: { site: string; email: string; name: string } | null;
}
/** What a list can be of: a Linear team, a Jira board (`sprints` where it runs sprints). */
export interface IssueScope {
  id: string;
  name: string;
  note?: string;
  sprints?: boolean;
}
/** The teams or boards found, and whether the tracker has more than these, the first it gave. */
export interface IssueScopes {
  scopes: IssueScope[];
  more: boolean;
}
/** A few kinds every tracker's states map to, so they look alike. */
export type IssueStateKind = 'backlog' | 'todo' | 'doing' | 'review' | 'done' | 'other';
export interface Issue {
  id: string;
  /** Its tracker's name for it: `ENG-123`. */
  key: string;
  title: string;
  url: string;
  assignee: string | null;
  priority: string | null;
  updated: string;
}
export interface IssueQuery {
  tracker: Tracker;
  /** The team or board, by its id. */
  scope: string;
  /** Only those assigned to the person. */
  mine: boolean;
  /** Only the active cycle's or sprint's. */
  current: boolean;
  text: string;
}
/** A list's issues by the states they are in, in the tracker's order; `period` the active cycle's or sprint's name;
 *  `more` when the tracker has more issues than these, the first it gave. */
export interface IssueList {
  groups: { id: string; name: string; kind: IssueStateKind; issues: Issue[] }[];
  period: string | null;
  more: boolean;
}
export interface IssueDetail {
  description: string;
}
/** GitHub as this computer's GitHub CLI is signed in: `missing` with no CLI, `signed-out` with one signed in to no one. */
export interface GitHubState {
  cli: 'ready' | 'missing' | 'signed-out';
  login: string | null;
}

/** What a dictation's helper says while it listens (`shell/dictation.ts`):
 *  - `preparing`: the system is fetching its speech model for the language, `progress` of it (0 to 1) here; once only.
 *  - `heard`: `settled` is words that will not change again, to add to what was said (empty when none settled);
 *    `unsettled` is every word heard after them, as the recognizer has it now.
 *  - `failed`: it cannot listen: `unsupported_system` on a macOS without the recognizer (before 26),
 *    `unsupported_language` where the system recognizes none of the person's languages, else `failed`.
 *  - `done`: the sound has ended and every word is settled. Nothing follows `done` or `failed`. */
export type DictationHeard =
  | { type: 'preparing'; progress: number }
  | { type: 'heard'; settled: string; unsettled: string }
  | { type: 'failed'; code: 'unsupported_system' | 'unsupported_language' | 'failed' }
  | { type: 'done' };
/** The same, with the dictation it is about: the number `dictation.start` gave. */
export type DictationEvent = DictationHeard & { session: number };

/** An editor on this computer, as the shell names it (`shell/editors.ts`). */
export interface Editor {
  id: string;
  name: string;
}

/** One of an agent's files, as `files.view` is asked for it. */
export interface FileAsked {
  machine: string;
  agent: string;
  path: string;
}

/** This machine's engine as the shell finds it: its loopback address (`http://127.0.0.1:<port>`), or null while it
 *  isn't running. */
export interface EngineReach {
  url: string | null;
  /** Why it isn't running, or isn't used, in words. */
  problem: string | null;
  /** `engine` when it runs but is too old for this app, which updating it (`machines.updateEngine`) mends. */
  needs: 'engine' | null;
}

/** A machine whose engine the page reaches: this one, or one reached over SSH (`shell/machines.ts`). Its engine is at
 *  a loopback address either way (another machine's through a forwarded port), and the shell adds that engine's token
 *  to every request to it, so the page never holds one. */
export interface MachineView {
  /** `this` for this machine. */
  id: string;
  name: string;
  kind: 'this' | 'ssh';
  /** What SSH is given to reach it: a name, an alias, `user@host`. */
  host: string | null;
  /** Its engine's address while it is reached. */
  url: string | null;
  state: 'connecting' | 'ready' | 'failed';
  /** Why it isn't reached, in words. */
  problem: string | null;
  /** What the person can do about it. When it refused the sign-in: `password`, sign in there once with their password
   *  (`machines.signIn`); `key`, a machine that takes keys only, add this computer's key there by hand
   *  (`machines.key`). When its engine is too old for this app: `engine`, update it (`machines.updateEngine`). Null
   *  for any other state. */
  needs: 'password' | 'key' | 'engine' | null;
  /** What its agents need and it lacks: `Node.js`, `Claude Code`. */
  missing: string[];
}

/** A pairing that is open (`shell/pairing.ts`): what the page shows for a phone to scan. */
export interface PairingView {
  /** The QR code, one string a row: `1` where a module is dark. Two clear modules border it. */
  rows: string[];
  /** When it stops being good, in milliseconds since the epoch. */
  until: number;
  /** Where the phone will look for this computer, in the order it tries them. */
  addresses: string[];
}

export interface ShellBridge {
  platform: 'darwin' | 'win32' | 'linux';
  /** The machines whose engines the page reaches, this one first (`shell/machines.ts`). */
  machines: {
    list(): Promise<MachineView[]>;
    /** Any of them changed: reached, lost, renamed, added or removed. Returns the call that stops listening. */
    onChange(listener: (machines: MachineView[]) => void): () => void;
    /** Adds a machine reached over SSH, and connects to it: refused `machine_host_invalid` or `machine_exists`. */
    add(host: string, name: string): Promise<Outcome<MachineView>>;
    /** Gives a machine, this one too, the name it goes by: refused `machine_name_invalid` or `machine_not_found`. */
    rename(id: string, name: string): Promise<Outcome>;
    /** Forgets a machine reached over SSH. Its engine and its agents run on there. */
    remove(id: string): Promise<Outcome>;
    /** Connects to a machine again now. */
    retry(id: string): Promise<void>;
    /** Signs in to a machine once with the person's password there, which adds this computer's key to its
     *  `authorized_keys`, then connects. The password is not kept. Refused `machine_password_refused` (it wasn't
     *  accepted), `machine_sign_in_failed`, `machine_key_failed` or `machine_not_found`. */
    signIn(id: string, password: string): Promise<Outcome>;
    /** This computer's public key, as one line of `authorized_keys`, to add to a machine by hand. Refused
     *  `machine_key_failed`. */
    key(): Promise<Outcome<string>>;
    /** Puts the engine's release this app carries in place of a machine's engine, this one's too, and has the
     *  engine there run it; what its agents run goes on. Refused `engine_update_failed` (why is the machine's
     *  problem) or `machine_not_found`. */
    updateEngine(id: string): Promise<Outcome>;
  };
  /** Letting a phone in on this computer over its own SSH server (`shell/pairing.ts`). One pairing at a time. */
  pairing: {
    /** Opens one, ending any before it: the code to show. Refused `pairing_ssh_off` (no SSH server answers here),
     *  `pairing_unsupported`, `pairing_failed`. */
    start(): Promise<Outcome<PairingView>>;
    /** Ends it: its code is good no more. A phone already let in stays in. */
    end(): void;
    /** Puts the open pairing's code on the clipboard as text, for a phone that can't scan it. */
    copy(): void;
    /** A phone was let in. Returns the call that stops listening. */
    onPaired(listener: () => void): () => void;
    /** Opens System Settings at Sharing, where Remote Login is turned on: the person does that, this app never. */
    openSharing(): void;
  };
  /** The person's editors on this computer (`shell/editors.ts`). */
  editor: {
    /** The editors this computer has, in the order they are offered. */
    list(): Promise<Editor[]>;
    /** Opens a folder or a file in one of them: the editor's name and the path opened, or why not (`editor_missing`,
     *  `path_missing`, `open_failed`). */
    open(editor: string, path: string): Promise<Outcome<{ name: string; path: string }>>;
  };
  /** One of an agent's files in this computer's own viewer (`shell/viewer.ts`). */
  files: {
    /** Shows a file in the system's viewer (Quick Look on macOS): `viewer`. Where there is none, the file is shown in
     *  its folder: `folder`. On `this` machine `path` is the file's whole path here, and the file itself is shown. On
     *  another, `path` is its path in the agent's folder, and that machine's engine sends a copy to show, one at a
     *  time: a new ask ends the one before. Refused with the engine's own code, or `machine_unreachable`,
     *  `files_not_sent` (an engine from before it sent files), `file_not_kept`, `file_not_found`, `view_ended`. */
    view(asked: FileAsked): Promise<Outcome<'viewer' | 'folder'>>;
    /** Ends the copy arriving. */
    end(): void;
    /** How much of the copy arriving is here, from 0 to 1. Returns the call that stops listening. */
    onArriving(listener: (arriving: FileAsked & { part: number }) => void): () => void;
  };
  /** This computer's folders, for choosing where an agent works (`shell/folders.ts`). */
  folders: {
    /** The repository a folder is in, as its top folder, or null when it is in none. */
    repository(folder: string): Promise<string | null>;
    /** A thumbnail of a file attached to a message on this machine, as the system draws one (Quick Look on macOS),
     *  as a PNG data URL; null for a file it can't draw, or one that isn't an attachment. */
    thumbnail(path: string): Promise<string | null>;
    /** A folder's repository's branches, the one checked out first. */
    branches(folder: string): Promise<{ current: string | null; branches: string[] }>;
  };
  /** The person's issue trackers, reached from this computer with keys kept encrypted by it (`shell/issues.ts`). Each
   *  failure is a code: `issues_unauthorized`, `issues_unreachable`, `issues_not_connected`, `issues_fields_missing`,
   *  `issues_not_found`, `issues_failed`. */
  issues: {
    connections(): Promise<IssueConnections>;
    /** Keeps a tracker's keys once they work: Linear's `key`; Jira's `site`, `email` and `token`. */
    connect(tracker: Tracker, fields: Record<string, string>): Promise<Outcome<IssueConnections>>;
    disconnect(tracker: Tracker): Promise<IssueConnections>;
    scopes(tracker: Tracker, text: string): Promise<Outcome<IssueScopes>>;
    list(query: IssueQuery): Promise<Outcome<IssueList>>;
    detail(tracker: Tracker, id: string): Promise<Outcome<IssueDetail>>;
  };
  /** GitHub through this computer's GitHub CLI (`shell/github.ts`): how it is signed in, and signing it in with a
   *  token (`github_cli_missing` with no CLI). */
  github: {
    state(): Promise<GitHubState>;
    connect(token: string): Promise<Outcome<GitHubState>>;
  };
  /** Dictation by the speech recognizer macOS has on the computer (`shell/dictation.ts`): the page listens to the
   *  microphone and hands its sound over, and is told the words heard in it as they come. One at a time. */
  dictation: {
    /** Starts one, once the app may hear the microphone (the person is asked the first time), ending any before it.
     *  Its number, or why not: `dictation_unsupported` (no Mac, or an app without its helper), `microphone_denied`,
     *  `dictation_ended` (another start or a stop came meanwhile). */
    start(): Promise<Outcome<number>>;
    /** A piece of the microphone's sound: 16 kHz, mono, 16-bit samples. */
    sound(session: number, samples: ArrayBuffer): void;
    /** The sound has ended: the words not settled yet are settled, then `done` is told. */
    finish(session: number): void;
    /** Ends it at once; nothing more is told of it. */
    cancel(session: number): void;
    /** What dictations say. Returns the call that stops listening. */
    onEvent(listener: (event: DictationEvent) => void): () => void;
  };
  /** The Web tabs' pages and their store (`shell/web.ts`, `shell/web-cookies.ts`). A page is named by its web
   *  contents' id. */
  web: {
    /** The whole page as a PNG, scrolled parts included, or only a part of it (in CSS pixels from its top left);
     *  null for no such page. */
    screenshot(
      page: number,
      part?: { x: number; y: number; width: number; height: number },
    ): Promise<ArrayBuffer | null>;
    /** Saves the whole page as a PNG where the person chooses: the path it went to, or `cancelled`, `page_missing`. */
    saveScreenshot(page: number): Promise<Outcome<string>>;
    /** Empties the Web tabs' cookies, cache and storage. */
    clearData(): Promise<void>;
    /** The browsers on this computer with cookies to bring over. */
    cookieSources(): Promise<CookieSource[]>;
    /** The sites one of them has cookies for, the most first. */
    cookieSites(source: string): Promise<Outcome<CookieSite[]>>;
    /** Brings the cookies of the sites chosen into the Web tabs: how many came, or why none did
     *  (`cookies_key_refused`, `cookies_blocked`, `cookies_unreadable`, `cookies_source_missing`). */
    importCookies(source: string, sites: string[]): Promise<Outcome<number>>;
    /** Opens System Settings at Full Disk Access, where the person can let this app read another browser's data. */
    openFullDiskAccess(): void;
  };
  /** Keeps a visual the agent showed (a whole page) for a frame to load as a page of its own: its address, or null. */
  widget(page: string): Promise<string | null>;
  /** Shows a folder or a file in Finder. */
  showInFolder(path: string): void;
  /** Opens an address in the person's own browser. */
  openOutside(url: string): void;
  /** Tells the window which theme the page is in, so its own ground and menus match. The page keeps the choice. */
  setAppearance(appearance: Appearance): Promise<void>;
  /** Opens the system's own panel for choosing a folder on this computer, starting at the folder given. The answer
   *  is the folder chosen, with the person's own folder written `~`, or null when they chose none. */
  chooseFolder(start: string): Promise<string | null>;
  windowState(): Promise<WindowState>;
  /** Each returns the call that stops listening. */
  onWindowState(listener: (state: WindowState) => void): () => void;
  onCommand(listener: (command: Command) => void): () => void;
}

export const channel = {
  dictationStart: 'dictation:start',
  dictationSound: 'dictation:sound',
  dictationFinish: 'dictation:finish',
  dictationCancel: 'dictation:cancel',
  dictationEvent: 'dictation:event',
  widgetsPut: 'widgets:put',
  webScreenshot: 'web:screenshot',
  webSaveScreenshot: 'web:save-screenshot',
  webClearData: 'web:clear-data',
  webCookieSources: 'web:cookie-sources',
  webCookieSites: 'web:cookie-sites',
  webImportCookies: 'web:import-cookies',
  webFullDiskAccess: 'web:full-disk-access',
  githubState: 'github:state',
  githubConnect: 'github:connect',
  issuesConnections: 'issues:connections',
  issuesConnect: 'issues:connect',
  issuesDisconnect: 'issues:disconnect',
  issuesScopes: 'issues:scopes',
  issuesList: 'issues:list',
  issuesDetail: 'issues:detail',
  machinesList: 'machines:list',
  machinesChanged: 'machines:changed',
  machinesAdd: 'machines:add',
  machinesRename: 'machines:rename',
  machinesRemove: 'machines:remove',
  machinesRetry: 'machines:retry',
  machinesSignIn: 'machines:sign-in',
  machinesKey: 'machines:key',
  machinesUpdateEngine: 'machines:update-engine',
  pairingStart: 'pairing:start',
  pairingEnd: 'pairing:end',
  pairingCopy: 'pairing:copy',
  pairingPaired: 'pairing:paired',
  pairingSharing: 'pairing:sharing',
  filesView: 'files:view',
  filesEnd: 'files:end',
  filesArriving: 'files:arriving',
  editorList: 'editor:list',
  editorOpen: 'editor:open',
  showInFolder: 'show-in-folder',
  openOutside: 'open-outside',
  setAppearance: 'appearance:set',
  chooseFolder: 'folder:choose',
  foldersRepository: 'folders:repository',
  foldersBranches: 'folders:branches',
  foldersThumbnail: 'folders:thumbnail',
  windowState: 'window-state',
  windowStateChanged: 'window-state:changed',
  command: 'command',
} as const;
