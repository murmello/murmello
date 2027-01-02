import type { Appearance } from '../../shell/bridge.ts';
import { glided } from '../lib/glide.ts';
import { createStore } from './store.ts';
import type { PanelName } from './types.ts';
import { type Finish, isFinish, isMethod, type Method } from './worktree.ts';

export type Route =
  | { screen: 'home' }
  | { screen: 'agent'; agent: string }
  | { screen: 'needs-you' }
  | { screen: 'machines' }
  | { screen: 'team' }
  | { screen: 'settings' }
  | { screen: 'profiles' };

export const tabs = [
  'changes',
  'terminal',
  'web',
  'pr',
  'sandbox',
  'files',
  'computer',
  'issues',
  'workspace',
] as const;
export type TabKind = (typeof tabs)[number];
export type TabId = TabKind | `${TabKind}-${number}`;
export const kindOf = (tab: TabId): TabKind => tab.replace(/-\d+$/, '') as TabKind;
export const numberOf = (tab: TabId): number => Number(/-(\d+)$/.exec(tab)?.[1] ?? 1);
export const startingTabs: readonly TabKind[] = ['changes', 'terminal', 'web', 'pr', 'files', 'issues'];
const starting = (tab: TabId) => (startingTabs as readonly TabId[]).includes(tab);
export const repeatable: readonly TabKind[] = ['terminal', 'web', 'files'];

export interface AgentView {
  tab: TabId;
  added: TabId[];
  closed: TabId[];
  lower: TabId[];
  lowerTab: TabId | null;
  split: number;
  openFiles: string[];
  changesSeen: boolean;
}

export const UTILITY = { min: 380, initial: 470, max: 920 } as const;

export interface UI {
  route: Route;
  past: Route[];
  ahead: Route[];
  sidebar: 'open' | 'closed';
  peek: boolean;
  narrow: boolean;
  phone: boolean;
  phonePanel: string | null;
  utility: boolean;
  utilityFull: boolean;
  utilityWidth: number;
  panes: Panes | null;
  panels: Record<string, boolean>;
  views: Record<string, AgentView>;
  theme: Appearance;
  drafts: Record<string, string>;
  renaming: string | null;
  unseen: string[];
  setAside: string[];
  started: { apart: boolean; finish: Finish; method: Method };
  folders: Record<string, string[]>;
  replyAsked: number;
  sheet: Sheet | null;
}

export type Panes = { agent: string } | { dir: 'row' | 'col'; a: Panes; b: Panes };
export type Edge = 'left' | 'right' | 'top' | 'bottom';

export const MOST_PANES = 4;

export interface CookiesInto {
  machine: string;
  agent: string | null;
  name: string;
}

export type Sheet =
  | { kind: 'add-machine' }
  | { kind: 'pair-phone' }
  | { kind: 'import-cookies'; into: CookiesInto }
  | { kind: 'find' }
  | { kind: 'command'; agent: string; view: CommandView };

export type CommandView = 'context' | 'mcp' | 'help' | 'tasks' | PanelName;

const KEY = 'murmello.ui.1';
const SET_ASIDE = 200;
export const SPLIT = { min: 0.25, initial: 0.56, max: 0.75 } as const;
const freshView: AgentView = {
  tab: 'changes',
  added: [],
  closed: [...startingTabs],
  lower: [],
  lowerTab: null,
  split: SPLIT.initial,
  openFiles: [],
  changesSeen: false,
};

function kept(): Partial<UI> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return found && typeof found === 'object' ? (found as Partial<UI>) : {};
  } catch {
    return {};
  }
}

function knownRoute(route: unknown): Route | null {
  const screen = (route as { screen?: unknown } | null)?.screen;
  if (screen === 'agent') return typeof (route as { agent?: unknown }).agent === 'string' ? (route as Route) : null;
  return ['home', 'needs-you', 'machines', 'settings', 'profiles'].includes(screen as string) ? (route as Route) : null;
}

export function initialUI(first: Route, saved: Partial<UI> = {}): UI {
  const width = typeof saved.utilityWidth === 'number' ? saved.utilityWidth : UTILITY.initial;
  return {
    route: knownRoute(saved.route) ?? first,
    past: [],
    ahead: [],
    sidebar: saved.sidebar === 'closed' ? 'closed' : 'open',
    peek: false,
    panes: panesKept(saved.panes),
    panels: Object.fromEntries(Object.entries(saved.panels ?? {}).filter(([, shown]) => typeof shown === 'boolean')),
    narrow: false,
    phone: false,
    phonePanel: null,
    utility: saved.utility !== false,
    utilityFull: false,
    utilityWidth: Math.min(UTILITY.max, Math.max(UTILITY.min, width)),
    views: Object.fromEntries(
      Object.entries(saved.views ?? {}).map(([agent, view]) => [agent, tidy({ ...freshView, ...view })]),
    ),
    theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
    drafts: saved.drafts ?? {},
    renaming: null,
    unseen: Array.isArray(saved.unseen) ? saved.unseen.filter((each): each is string => typeof each === 'string') : [],
    setAside: Array.isArray(saved.setAside)
      ? saved.setAside.filter((each): each is string => typeof each === 'string').slice(-SET_ASIDE)
      : [],
    started: {
      apart: saved.started?.apart !== false,
      finish: isFinish(saved.started?.finish) ? saved.started.finish : 'ask',
      method: saved.started && isMethod(saved.started.method) ? saved.started.method : 'merge',
    },
    folders: foldersOf(saved.folders),
    replyAsked: 0,
    sheet: null,
  };
}

const FOLDERS = 12;

function foldersOf(saved: unknown): Record<string, string[]> {
  if (!saved || typeof saved !== 'object') return {};
  return Object.fromEntries(
    Object.entries(saved).map(([machine, list]) => [
      machine,
      Array.isArray(list) ? list.filter((each): each is string => typeof each === 'string').slice(0, FOLDERS) : [],
    ]),
  );
}

export const rememberFolder = (machine: string, folder: string) =>
  ui.set((state) => {
    const before = state.folders[machine] ?? [];
    return {
      ...state,
      folders: { ...state.folders, [machine]: [folder, ...before.filter((each) => each !== folder)].slice(0, FOLDERS) },
    };
  });

export const ui = createStore<UI>(initialUI({ screen: 'home' }));

export function restoreUI(first: Route): void {
  ui.set(initialUI(first, kept()));
  let saving: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(saving);
    saving = undefined;
    const {
      route,
      sidebar,
      utility,
      utilityWidth,
      views,
      drafts,
      theme,
      started,
      unseen,
      setAside,
      folders,
      panes,
      panels,
    } = ui.get();
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          route,
          sidebar,
          utility,
          utilityWidth,
          views,
          drafts,
          theme,
          started,
          unseen,
          setAside,
          folders,
          panes,
          panels,
        }),
      );
    } catch {}
  };
  ui.subscribe(() => {
    clearTimeout(saving);
    saving = setTimeout(save, 300);
  });
  window.addEventListener('pagehide', () => {
    if (saving) save();
  });
}

export const viewOf = (state: UI, agent: string): AgentView => state.views[agent] ?? freshView;

export const noticeKey = (agent: string, at: number | string) => `${agent}@${at}`;
export const setNoticeAside = (agent: string, at: number | string) =>
  ui.set((state) => {
    const key = noticeKey(agent, at);
    return state.setAside.includes(key) ? state : { ...state, setAside: [...state.setAside, key].slice(-SET_ASIDE) };
  });

export function noteFinished(agents: readonly string[]): void {
  ui.set((state) => {
    const shown = agentsShown(state);
    const fresh = agents.filter((agent) => !shown.includes(agent) && !state.unseen.includes(agent));
    return fresh.length ? { ...state, unseen: [...state.unseen, ...fresh] } : state;
  });
}

export function seeOpen(): void {
  ui.set((state) => {
    const shown = agentsShown(state);
    const unseen = state.unseen.filter((agent) => !shown.includes(agent));
    return unseen.length === state.unseen.length ? state : { ...state, unseen };
  });
}

export type Where = 'upper' | 'lower';

export function tabsOf(view: AgentView): Record<Where, TabId[]> {
  const open = [...startingTabs.filter((tab) => !view.closed.includes(tab)), ...view.added];
  const lower = view.lower.filter((tab) => open.includes(tab));
  return { upper: open.filter((tab) => !lower.includes(tab)), lower };
}

export function closable(view: AgentView): boolean {
  const { upper, lower } = tabsOf(view);
  return upper.length + lower.length > 0;
}

function known(tab: TabId): boolean {
  const kind = kindOf(tab);
  if (!(tabs as readonly string[]).includes(kind)) return false;
  return tab === kind || (numberOf(tab) > 1 && repeatable.includes(kind));
}

function tidy(kept: AgentView): AgentView {
  const given = kept.added.every(known) ? kept : { ...kept, added: kept.added.filter(known) };
  const view = given;
  let { upper, lower } = tabsOf(view);
  if (!upper.length) [upper, lower] = [lower, []];
  return {
    ...view,
    lower,
    tab: upper.includes(view.tab) ? view.tab : (upper[0] ?? 'changes'),
    lowerTab: view.lowerTab && lower.includes(view.lowerTab) ? view.lowerTab : (lower[0] ?? null),
    split: Math.min(SPLIT.max, Math.max(SPLIT.min, view.split)),
  };
}

function change(agent: string, edit: (view: AgentView) => AgentView): void {
  ui.set((state) => ({ ...state, views: { ...state.views, [agent]: tidy(edit(viewOf(state, agent))) } }));
}

export const sameRoute = (a: Route, b: Route): boolean => JSON.stringify(a) === JSON.stringify(b);

const TRAIL = 50;

export const startFrom = createStore<string | null>(null);
export const startOn = createStore<string | null>(null);

export const go = (route: Route) => {
  startFrom.set(null);
  startOn.set(null);
  ui.set((state) => ({
    ...state,
    route,
    peek: false,
    utilityFull: false,
    phonePanel: route.screen === 'agent' && state.phonePanel === route.agent ? state.phonePanel : null,
    ...(sameRoute(state.route, route) ? {} : { past: [...state.past, state.route].slice(-TRAIL), ahead: [] }),
  }));
};

export const goBack = () =>
  ui.set((state) => {
    const to = state.past.at(-1);
    return to
      ? {
          ...state,
          route: to,
          peek: false,
          utilityFull: false,
          past: state.past.slice(0, -1),
          ahead: [state.route, ...state.ahead],
        }
      : state;
  });
export const goForward = () =>
  ui.set((state) => {
    const [to, ...rest] = state.ahead;
    return to
      ? { ...state, route: to, peek: false, utilityFull: false, past: [...state.past, state.route], ahead: rest }
      : state;
  });

export const startMenu = createStore(false);

export function openNewAgent(from: string | null = null, on: string | null = null): void {
  closeSheet();
  if (sidebarHidden(ui.get())) go({ screen: 'home' });
  startOn.set(on);
  startFrom.set(from);
  if (!sidebarHidden(ui.get())) startMenu.set(true);
}

export const setRenaming = (agent: string | null) =>
  ui.set((state) => (state.renaming === agent ? state : { ...state, renaming: agent }));

export const openAddMachine = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'add-machine' } }));
export const openPairPhone = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'pair-phone' } }));
export const openImportCookies = (into: CookiesInto) =>
  ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'import-cookies', into } }));

export const setDraft = (agent: string, text: string) =>
  ui.set((state) => ({ ...state, drafts: { ...state.drafts, [agent]: text } }));

export function addToDraft(agent: string, piece: string): void {
  ui.set((state) => {
    const now = state.drafts[agent] ?? '';
    const joined = !now || /\s$/.test(now) ? now + piece : `${now} ${piece}`;
    return { ...state, drafts: { ...state.drafts, [agent]: joined }, replyAsked: state.replyAsked + 1 };
  });
}

export function takeBackToDraft(agent: string, text: string): void {
  ui.set((state) => {
    const now = state.drafts[agent] ?? '';
    return {
      ...state,
      drafts: { ...state.drafts, [agent]: now ? `${text}\n\n${now}` : text },
      replyAsked: state.replyAsked + 1,
    };
  });
}

export const rememberStart = (started: UI['started']) => ui.set((state) => ({ ...state, started }));

export const openSettings = () => go({ screen: 'settings' });
export const setTheme = (theme: Appearance) => ui.set((state) => (state.theme === theme ? state : { ...state, theme }));
export const openFind = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'find' } }));
export const openCommand = (agent: string, view: CommandView) =>
  ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'command', agent, view } }));
export const closeSheet = () => ui.set((state) => (state.sheet ? { ...state, sheet: null } : state));

export const sidebarHidden = (state: UI) => state.narrow || state.sidebar === 'closed';

export function toggleSidebar(): void {
  ui.set((state) =>
    state.narrow
      ? { ...state, peek: !state.peek }
      : { ...state, sidebar: state.sidebar === 'open' ? 'closed' : 'open', peek: false },
  );
}

export const setPeek = (peek: boolean) =>
  ui.set((state) => (state.peek === peek || !sidebarHidden(state) ? state : { ...state, peek }));
export const setNarrow = (narrow: boolean) =>
  ui.set((state) => (state.narrow === narrow ? state : { ...state, narrow, peek: false }));

export const setPhone = (phone: boolean) =>
  ui.set((state) => (state.phone === phone ? state : { ...state, phone, phonePanel: null }));

export const AGENT_DRAG = 'application/x-murmello-agent';

function panesKept(saved: unknown): Panes | null {
  const whole = (node: unknown): node is Panes => {
    if (!node || typeof node !== 'object') return false;
    const each = node as Record<string, unknown>;
    if (typeof each.agent === 'string') return true;
    return (each.dir === 'row' || each.dir === 'col') && whole(each.a) && whole(each.b);
  };
  return whole(saved) ? saved : null;
}

export const agentsIn = (node: Panes): string[] =>
  'agent' in node ? [node.agent] : [...agentsIn(node.a), ...agentsIn(node.b)];

export function panesOf(panes: Panes | null, route: Route): Panes | null {
  if (route.screen !== 'agent') return null;
  return panes && agentsIn(panes).includes(route.agent) ? panes : { agent: route.agent };
}

export const agentsShown = (state: UI): string[] => {
  const panes = panesOf(state.panes, state.route);
  return panes ? agentsIn(panes) : [];
};

function without(node: Panes, agent: string): Panes | null {
  if ('agent' in node) return node.agent === agent ? null : node;
  const a = without(node.a, agent);
  const b = without(node.b, agent);
  if (!a) return b;
  if (!b) return a;
  return { ...node, a, b };
}

export function openAt(agent: string, target: string, edge: Edge): void {
  glided(() =>
    ui.set((state) => {
      const shown = panesOf(state.panes, state.route);
      if (!shown || agent === target) return state;
      const rest = without(shown, agent);
      if (!rest || agentsIn(rest).length >= MOST_PANES) return state;
      const dir = edge === 'left' || edge === 'right' ? 'row' : 'col';
      const first = edge === 'left' || edge === 'top';
      const split = (node: Panes): Panes => {
        if ('agent' in node) {
          if (node.agent !== target) return node;
          const added = { agent };
          return { dir, a: first ? added : node, b: first ? node : added };
        }
        return { ...node, a: split(node.a), b: split(node.b) };
      };
      return { ...state, panes: split(rest) };
    }),
  );
}

export function closePane(agent: string): void {
  glided(() => {
    const state = ui.get();
    const shown = panesOf(state.panes, state.route);
    if (!shown) return;
    const rest = without(shown, agent);
    ui.set((now) => ({ ...now, panes: rest }));
    if (rest && state.route.screen === 'agent' && state.route.agent === agent) {
      const next = agentsIn(rest)[0];
      if (next) go({ screen: 'agent', agent: next });
    }
  });
}

export const panelShown = (state: UI, agent: string): boolean =>
  state.phone ? state.phonePanel === agent : (state.panels[agent] ?? state.utility);

const showPanel = (agent: string) =>
  ui.set((state) => {
    if (panelShown(state, agent)) return state;
    return state.phone ? { ...state, phonePanel: agent } : { ...state, panels: { ...state.panels, [agent]: true } };
  });

export function toggleUtility(agent?: string): void {
  ui.set((state) => {
    const whose = agent ?? (state.route.screen === 'agent' ? state.route.agent : null);
    if (!whose) return { ...state, utility: !state.utility, utilityFull: false };
    const shown = !panelShown(state, whose);
    if (state.phone) return { ...state, phonePanel: shown ? whose : null, utilityFull: false };
    return { ...state, panels: { ...state.panels, [whose]: shown }, utilityFull: false };
  });
}

export function toggleUtilityFull(agent?: string): void {
  const state = ui.get();
  const whose = agent ?? (state.route.screen === 'agent' ? state.route.agent : null);
  const full = !(state.utilityFull && state.route.screen === 'agent' && state.route.agent === whose);
  if (whose) {
    go({ screen: 'agent', agent: whose });
    showPanel(whose);
  }
  ui.set((now) => ({ ...now, utility: whose ? now.utility : true, utilityFull: full }));
}
export const setUtilityWidth = (width: number) =>
  ui.set((state) => ({ ...state, utilityWidth: Math.round(Math.min(UTILITY.max, Math.max(UTILITY.min, width))) }));

export function showTab(agent: string, tab: TabId): void {
  showPanel(agent);
  change(agent, (view) => {
    const closed = view.closed.filter((each) => each !== tab);
    const added = starting(tab) || view.added.includes(tab) ? view.added : [...view.added, tab];
    return view.lower.includes(tab) ? { ...view, added, closed, lowerTab: tab } : { ...view, added, closed, tab };
  });
}

export function addTab(agent: string, tab: TabId): void {
  change(agent, (view) => ({
    ...view,
    added: starting(tab) || view.added.includes(tab) ? view.added : [...view.added, tab],
    closed: view.closed.filter((each) => each !== tab),
  }));
}

export function anotherOf(view: AgentView, kind: TabKind): TabId {
  const { upper, lower } = tabsOf(view);
  const mine = [...upper, ...lower].filter((tab) => kindOf(tab) === kind);
  return repeatable.includes(kind) && mine.length ? `${kind}-${Math.max(...mine.map(numberOf)) + 1}` : kind;
}

export function openAnother(agent: string, kind: TabKind): TabId {
  const tab = anotherOf(viewOf(ui.get(), agent), kind);
  showTab(agent, tab);
  return tab;
}

export function terminalTabOf(view: AgentView): TabId {
  if (kindOf(view.tab) === 'terminal') return view.tab;
  if (view.lowerTab && kindOf(view.lowerTab) === 'terminal') return view.lowerTab;
  const { upper, lower } = tabsOf(view);
  return [...upper, ...lower].find((tab) => kindOf(tab) === 'terminal') ?? 'terminal';
}

export function closeTab(agent: string, tab: TabId): void {
  change(agent, (view) => {
    const { upper, lower } = tabsOf(view);
    if (!closable(view) || ![...upper, ...lower].includes(tab)) return view;
    return {
      ...view,
      added: view.added.filter((each) => each !== tab),
      closed: starting(tab) ? [...view.closed, tab] : view.closed,
      lower: view.lower.filter((each) => each !== tab),
    };
  });
}

export function moveTab(agent: string, tab: TabId, to: Where): void {
  change(agent, (view) => {
    const { upper, lower } = tabsOf(view);
    if (to === 'lower')
      return upper.includes(tab) && upper.length > 1 ? { ...view, lower: [...lower, tab], lowerTab: tab } : view;
    return lower.includes(tab) ? { ...view, lower: lower.filter((each) => each !== tab), tab } : view;
  });
}

export const setSplit = (agent: string, share: number) => change(agent, (view) => ({ ...view, split: share }));

export function toggleFile(agent: string, path: string): void {
  change(agent, (view) => ({
    ...view,
    openFiles: view.openFiles.includes(path)
      ? view.openFiles.filter((each) => each !== path)
      : [...view.openFiles, path],
  }));
}

export const setOpenFiles = (agent: string, paths: string[]) =>
  change(agent, (view) => ({ ...view, openFiles: paths }));

export function openFirstFile(agent: string, path: string): void {
  if (viewOf(ui.get(), agent).changesSeen) return;
  change(agent, (view) => ({
    ...view,
    changesSeen: true,
    openFiles: view.openFiles.length ? view.openFiles : [path],
  }));
}

export const sidebarList = createStore<'active' | 'archived'>('active');

export function showArchived() {
  sidebarList.set('archived');
}
