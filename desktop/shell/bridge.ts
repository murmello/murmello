export type Appearance = 'system' | 'light' | 'dark';

export type Command = 'toggle-sidebar' | 'toggle-utility' | 'new-agent' | 'find' | 'settings' | 'back' | 'forward';

export const commands: readonly Command[] = [
  'toggle-sidebar',
  'toggle-utility',
  'new-agent',
  'find',
  'settings',
  'back',
  'forward',
];

export interface WindowState {
  fullScreen: boolean;
  focused: boolean;
}

export type Outcome<T = null> = { done: T } | { failed: string };

export type PageWant = 'camera' | 'microphone' | 'location' | 'notifications' | 'clipboard';

export interface PageAsk {
  id: number;
  origin: string;
  within: string | null;
  wants: PageWant[];
}

export interface CookieSource {
  id: string;
  browser: string;
  profile: string | null;
  blocked: boolean;
}
export interface CookieSite {
  site: string;
  cookies: number;
}

export type Tracker = 'linear' | 'jira';
export interface IssueConnections {
  linear: { name: string } | null;
  jira: { site: string; email: string; name: string } | null;
}
export interface IssueScope {
  id: string;
  name: string;
  note?: string;
  sprints?: boolean;
}
export interface IssueScopes {
  scopes: IssueScope[];
  more: boolean;
}
export type IssueStateKind = 'backlog' | 'todo' | 'doing' | 'review' | 'done' | 'other';
export interface Issue {
  id: string;
  key: string;
  title: string;
  url: string;
  assignee: string | null;
  priority: string | null;
  updated: string;
}
export interface IssueQuery {
  tracker: Tracker;
  scope: string;
  mine: boolean;
  current: boolean;
  text: string;
}
export interface IssueList {
  groups: { id: string; name: string; kind: IssueStateKind; issues: Issue[] }[];
  period: string | null;
  more: boolean;
}
export interface IssueDetail {
  description: string;
}
export interface GitHubState {
  cli: 'ready' | 'missing' | 'signed-out';
  login: string | null;
}

export type DictationHeard =
  | { type: 'preparing'; progress: number }
  | { type: 'heard'; settled: string; unsettled: string }
  | { type: 'failed'; code: 'unsupported_system' | 'unsupported_language' | 'failed' }
  | { type: 'done' };
export type DictationEvent = DictationHeard & { session: number };

export interface Editor {
  id: string;
  name: string;
}

export interface FileAsked {
  machine: string;
  agent: string;
  path: string;
}

export interface EngineReach {
  url: string | null;
  problem: string | null;
  needs: 'engine' | null;
}

export interface NetworkCheck {
  about: string;
  state: 'ok' | 'warning' | 'problem';
  said: string;
  fix?: string;
}

export interface MachineView {
  id: string;
  name: string;
  kind: 'this' | 'ssh' | 'cloud';
  host: string | null;
  url: string | null;
  state: 'connecting' | 'ready' | 'failed' | 'asleep';
  problem: string | null;
  needs: 'password' | 'key' | 'engine' | null;
  missing: string[];
  guest?: 'view' | 'control';
  unshared?: boolean;
  team?: string;
  note?: string;
}

export interface PairingView {
  rows: string[];
  until: number;
  addresses: string[];
}

export interface ShellBridge {
  platform: 'darwin' | 'win32' | 'linux';
  machines: {
    list(): Promise<MachineView[]>;
    onChange(listener: (machines: MachineView[]) => void): () => void;
    add(host: string, name: string): Promise<Outcome<MachineView>>;
    rename(id: string, name: string): Promise<Outcome>;
    remove(id: string): Promise<Outcome>;
    retry(id: string): Promise<void>;
    signIn(id: string, password: string): Promise<Outcome>;
    key(): Promise<Outcome<string>>;
    updateEngine(id: string): Promise<Outcome>;
    checkNetwork(): Promise<Outcome<NetworkCheck[]>>;
  };
  pairing: {
    start(): Promise<Outcome<PairingView>>;
    end(): void;
    copy(): void;
    onPaired(listener: () => void): () => void;
    openSharing(): void;
  };
  editor: {
    list(): Promise<Editor[]>;
    open(editor: string, path: string): Promise<Outcome<{ name: string; path: string }>>;
  };
  files: {
    view(asked: FileAsked): Promise<Outcome<'viewer' | 'folder'>>;
    end(): void;
    onArriving(listener: (arriving: FileAsked & { part: number }) => void): () => void;
  };
  folders: {
    repository(folder: string): Promise<string | null>;
    thumbnail(path: string): Promise<string | null>;
    branches(folder: string): Promise<{ current: string | null; branches: string[] }>;
  };
  issues: {
    connections(): Promise<IssueConnections>;
    connect(tracker: Tracker, fields: Record<string, string>): Promise<Outcome<IssueConnections>>;
    disconnect(tracker: Tracker): Promise<IssueConnections>;
    scopes(tracker: Tracker, text: string): Promise<Outcome<IssueScopes>>;
    list(query: IssueQuery): Promise<Outcome<IssueList>>;
    detail(tracker: Tracker, id: string): Promise<Outcome<IssueDetail>>;
  };
  github: {
    state(): Promise<GitHubState>;
    connect(token: string): Promise<Outcome<GitHubState>>;
  };
  dictation: {
    start(): Promise<Outcome<number>>;
    sound(session: number, samples: ArrayBuffer): void;
    finish(session: number): void;
    cancel(session: number): void;
    onEvent(listener: (event: DictationEvent) => void): () => void;
  };
  web: {
    screenshot(
      page: number,
      part?: { x: number; y: number; width: number; height: number },
    ): Promise<ArrayBuffer | null>;
    saveScreenshot(page: number): Promise<Outcome<string>>;
    clearData(): Promise<void>;
    preview(machine: string, agent: string, apart: boolean): Promise<string | null>;
    cookieSources(): Promise<CookieSource[]>;
    cookieSites(source: string): Promise<Outcome<CookieSite[]>>;
    importCookies(source: string, sites: string[], machine: string, agent: string | null): Promise<Outcome<number>>;
    onAsks(listener: (asked: { page: number; asks: PageAsk[] }) => void): () => void;
    answerAsk(id: number, allow: boolean): Promise<boolean>;
    openFullDiskAccess(): void;
  };
  widget(page: string): Promise<string | null>;
  pathOf(file: File): string | null;
  showInFolder(path: string): void;
  openOutside(url: string): void;
  setAppearance(appearance: Appearance): Promise<void>;
  chooseFolder(start: string): Promise<string | null>;
  windowState(): Promise<WindowState>;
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
  webPreview: 'web:preview',
  webCookieSources: 'web:cookie-sources',
  webCookieSites: 'web:cookie-sites',
  webImportCookies: 'web:import-cookies',
  webAsks: 'web:asks',
  webAnswerAsk: 'web:answer-ask',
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
  machinesCheckNetwork: 'machines:check-network',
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
