import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from 'electron';
import {
  type Command,
  type CookieSite,
  type CookieSource,
  channel,
  commands,
  type DictationEvent,
  type Editor,
  type FileAsked,
  type GitHubState,
  type IssueConnections,
  type IssueDetail,
  type IssueList,
  type IssueScopes,
  type MachineView,
  type NetworkCheck,
  type Outcome,
  type PairingView,
  type ShellBridge,
  type WindowState,
} from './bridge.ts';

function listen<T>(name: string, listener: (value: T) => void): () => void {
  const heard = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(name, heard);
  return () => {
    ipcRenderer.removeListener(name, heard);
  };
}

const bridge: ShellBridge = {
  platform: process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux',
  machines: {
    list: () => ipcRenderer.invoke(channel.machinesList) as Promise<MachineView[]>,
    onChange: (listener) => listen<MachineView[]>(channel.machinesChanged, listener),
    add: (host, name) => ipcRenderer.invoke(channel.machinesAdd, host, name) as Promise<Outcome<MachineView>>,
    rename: (id, name) => ipcRenderer.invoke(channel.machinesRename, id, name) as Promise<Outcome>,
    remove: (id) => ipcRenderer.invoke(channel.machinesRemove, id) as Promise<Outcome>,
    retry: (id) => ipcRenderer.invoke(channel.machinesRetry, id) as Promise<void>,
    signIn: (id, password) => ipcRenderer.invoke(channel.machinesSignIn, id, password) as Promise<Outcome>,
    key: () => ipcRenderer.invoke(channel.machinesKey) as Promise<Outcome<string>>,
    updateEngine: (id) => ipcRenderer.invoke(channel.machinesUpdateEngine, id) as Promise<Outcome>,
    checkNetwork: () => ipcRenderer.invoke(channel.machinesCheckNetwork) as Promise<Outcome<NetworkCheck[]>>,
  },
  pairing: {
    start: () => ipcRenderer.invoke(channel.pairingStart) as Promise<Outcome<PairingView>>,
    end: () => ipcRenderer.send(channel.pairingEnd),
    copy: () => ipcRenderer.send(channel.pairingCopy),
    onPaired: (listener) => listen<undefined>(channel.pairingPaired, () => listener()),
    openSharing: () => ipcRenderer.send(channel.pairingSharing),
  },
  editor: {
    list: () => ipcRenderer.invoke(channel.editorList) as Promise<Editor[]>,
    open: (editor, path) =>
      ipcRenderer.invoke(channel.editorOpen, editor, path) as Promise<Outcome<{ name: string; path: string }>>,
  },
  dictation: {
    start: () => ipcRenderer.invoke(channel.dictationStart) as Promise<Outcome<number>>,
    sound: (session, samples) => ipcRenderer.send(channel.dictationSound, session, samples),
    finish: (session) => ipcRenderer.send(channel.dictationFinish, session),
    cancel: (session) => ipcRenderer.send(channel.dictationCancel, session),
    onEvent: (listener) => listen<DictationEvent>(channel.dictationEvent, listener),
  },
  web: {
    screenshot: (page, part) => ipcRenderer.invoke(channel.webScreenshot, page, part) as Promise<ArrayBuffer | null>,
    saveScreenshot: (page) => ipcRenderer.invoke(channel.webSaveScreenshot, page) as Promise<Outcome<string>>,
    clearData: () => ipcRenderer.invoke(channel.webClearData) as Promise<void>,
    preview: (machine, agent, apart) =>
      ipcRenderer.invoke(channel.webPreview, machine, agent, apart) as Promise<string | null>,
    cookieSources: () => ipcRenderer.invoke(channel.webCookieSources) as Promise<CookieSource[]>,
    cookieSites: (source) => ipcRenderer.invoke(channel.webCookieSites, source) as Promise<Outcome<CookieSite[]>>,
    importCookies: (source, sites, machine, agent) =>
      ipcRenderer.invoke(channel.webImportCookies, source, sites, machine, agent) as Promise<Outcome<number>>,
    onAsks: (listener) => listen(channel.webAsks, listener),
    answerAsk: (id, allow) => ipcRenderer.invoke(channel.webAnswerAsk, id, allow) as Promise<boolean>,
    openFullDiskAccess: () => ipcRenderer.send(channel.webFullDiskAccess),
  },
  widget: (page) => ipcRenderer.invoke(channel.widgetsPut, page) as Promise<string | null>,
  github: {
    state: () => ipcRenderer.invoke(channel.githubState) as Promise<GitHubState>,
    connect: (token) => ipcRenderer.invoke(channel.githubConnect, token) as Promise<Outcome<GitHubState>>,
  },
  issues: {
    connections: () => ipcRenderer.invoke(channel.issuesConnections) as Promise<IssueConnections>,
    connect: (tracker, fields) =>
      ipcRenderer.invoke(channel.issuesConnect, tracker, fields) as Promise<Outcome<IssueConnections>>,
    disconnect: (tracker) => ipcRenderer.invoke(channel.issuesDisconnect, tracker) as Promise<IssueConnections>,
    scopes: (tracker, text) => ipcRenderer.invoke(channel.issuesScopes, tracker, text) as Promise<Outcome<IssueScopes>>,
    list: (query) => ipcRenderer.invoke(channel.issuesList, query) as Promise<Outcome<IssueList>>,
    detail: (tracker, id) => ipcRenderer.invoke(channel.issuesDetail, tracker, id) as Promise<Outcome<IssueDetail>>,
  },
  files: {
    view: (asked) => ipcRenderer.invoke(channel.filesView, asked) as Promise<Outcome<'viewer' | 'folder'>>,
    end: () => ipcRenderer.send(channel.filesEnd),
    onArriving: (listener) => listen<FileAsked & { part: number }>(channel.filesArriving, listener),
  },
  folders: {
    repository: (folder) => ipcRenderer.invoke(channel.foldersRepository, folder) as Promise<string | null>,
    thumbnail: (path) => ipcRenderer.invoke(channel.foldersThumbnail, path) as Promise<string | null>,
    branches: (folder) =>
      ipcRenderer.invoke(channel.foldersBranches, folder) as Promise<{ current: string | null; branches: string[] }>,
  },
  pathOf: (file) => webUtils.getPathForFile(file) || null,
  showInFolder: (path) => ipcRenderer.send(channel.showInFolder, path),
  openOutside: (url) => ipcRenderer.send(channel.openOutside, url),
  setAppearance: (appearance) => ipcRenderer.invoke(channel.setAppearance, appearance) as Promise<void>,
  chooseFolder: (start) => ipcRenderer.invoke(channel.chooseFolder, start) as Promise<string | null>,
  windowState: () => ipcRenderer.invoke(channel.windowState) as Promise<WindowState>,
  onWindowState: (listener) => listen<WindowState>(channel.windowStateChanged, listener),
  onCommand: (listener) =>
    listen<string>(channel.command, (command) => {
      if ((commands as readonly string[]).includes(command)) listener(command as Command);
    }),
};

contextBridge.exposeInMainWorld('murmelloShell', bridge);
