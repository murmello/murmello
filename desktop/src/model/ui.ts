import type { Appearance } from '../../shell/bridge.ts';
import { glided } from '../lib/glide.ts';
import { createStore } from './store.ts';
import type { PanelName } from './types.ts';
import { type Finish, isFinish, isMethod, type Method } from './worktree.ts';

/** What the window is showing and how it is arranged: nothing here is the world's, all of it is this person's view
 *  of it, kept on this machine between launches. */

export type Route =
  /** Nothing picked: a conversation with no agent yet, which its first message makes, beside the tools it will have. */
  | { screen: 'home' }
  | { screen: 'agent'; agent: string }
  | { screen: 'needs-you' }
  | { screen: 'machines' }
  | { screen: 'settings' }
  /** The profiles an agent can be made on. Nothing leads here for now: every agent is made on the person's own
   *  settings, and the page waits for the kinds of agent that will each have a profile. */
  | { screen: 'profiles' };

/** The kinds of tab. */
export const tabs = ['workspace', 'changes', 'terminal', 'web', 'files', 'pr', 'issues'] as const;
export type TabKind = (typeof tabs)[number];
/** A tab: the first of a kind is named by its kind (`files`), and each other one opened beside it by its kind and its
 *  number (`files-2`). */
export type TabId = TabKind | `${TabKind}-${number}`;
export const kindOf = (tab: TabId): TabKind => tab.replace(/-\d+$/, '') as TabKind;
/** A tab's number among those of its kind: 1 for the first. */
export const numberOf = (tab: TabId): number => Number(/-(\d+)$/.exec(tab)?.[1] ?? 1);
/** The tabs an agent's island can have open by their kind alone. An agent starts with none open: its island lists them
 *  to open (`Launcher`), and lists them again whenever its last tab is closed. More open from the island's + button.
 *  The Workspace agent's tab is not one of an agent's own: it opens as an added tab. */
export const startingTabs: readonly TabKind[] = ['changes', 'terminal', 'web', 'files', 'pr', 'issues'];
const starting = (tab: TabId) => (startingTabs as readonly TabId[]).includes(tab);
/** The kinds of which another tab can be opened beside the first: each one shows something of its own. */
export const repeatable: readonly TabKind[] = ['terminal', 'web', 'files'];

export interface AgentView {
  /** The tab shown in the island of tabs. */
  tab: TabId;
  /** The added tabs, in the order they were opened. */
  added: TabId[];
  /** The starting tabs that were closed. */
  closed: TabId[];
  /** The tabs dragged out into an island of their own, under the first; none, and there is one island. */
  lower: TabId[];
  /** Which of those is shown. */
  lowerTab: TabId | null;
  /** The share of the column's height the upper island takes while there are two. */
  split: number;
  info: boolean;
  /** The changed files that are open, by path. */
  openFiles: string[];
  /** Its changes were looked at once: the first file opened by itself then, and what the person leaves open stays. */
  changesSeen: boolean;
}

export const UTILITY = { min: 380, initial: 470, max: 920 } as const;

export interface UI {
  route: Route;
  /** The screens left behind, the last one left at the end: where Back leads. */
  past: Route[];
  /** The screens gone back from, the nearest first: where Forward leads. Going anywhere new empties it. */
  ahead: Route[];
  sidebar: 'open' | 'closed';
  /** The hidden sidebar floating over the page while the pointer is on its button or on it. */
  peek: boolean;
  /** The window is too narrow for a sidebar column, so the sidebar only ever floats. */
  narrow: boolean;
  utility: boolean;
  /** The utility island alone on the stage, the conversation set aside. */
  utilityFull: boolean;
  utilityWidth: number;
  /** The agents open side by side, dragged there from the sidebar: halves split again, left and right or above and
   *  below. Null, or one that leaves out the agent shown, and that agent is open alone. */
  panes: Panes | null;
  /** Each agent's utility panel, shown or hidden; one not set takes `utility`. */
  panels: Record<string, boolean>;
  views: Record<string, AgentView>;
  /** Light or dark whatever the system says, or the system's own. */
  theme: Appearance;
  /** What is typed in each agent's reply box and not sent yet. */
  drafts: Record<string, string>;
  /** What is typed for a new agent and not sent yet: its first message. */
  firstDraft: string;
  /** The agent whose name is being typed over in its head, if one is. */
  renaming: string | null;
  /** The agents that finished a turn while the person was elsewhere: each shows as done until its conversation opens. */
  unseen: string[];
  /** The notices about agents' folders the person set aside (`noticeKey`), the latest last: each shows no more. */
  setAside: string[];
  /** Where the last agent started worked, what happened when it finished a turn, and how its work landed: the next one
   *  starts so. Settings' Worktrees tab sets the same. */
  started: { apart: boolean; finish: Finish; method: Method };
  /** The folders agents were started in lately on each machine, by its id, the latest first: a new agent starts in the
   *  first, and the rest are offered as it is typed. */
  folders: Record<string, string[]>;
  /** Counts up each time something is put in a reply box from elsewhere, so the box takes the keyboard. */
  replyAsked: number;
  /** What is open over the window, if anything. */
  sheet: Sheet | null;
}

/** Agents side by side: one agent, or a space split in two, `a` on the left (a row) or above (a column). */
export type Panes = { agent: string } | { dir: 'row' | 'col'; a: Panes; b: Panes };
/** The side of an agent's pane another is dropped on, to open there. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** The most agents open side by side. */
export const MOST_PANES = 4;

export type Sheet =
  /** Adding a machine reached over SSH. */
  | { kind: 'add-machine' }
  /** Letting an iPhone in on this computer: the code it scans. */
  | { kind: 'pair-phone' }
  /** Bringing cookies into the Web tabs from another browser on this computer. */
  | { kind: 'import-cookies' }
  /** Search: go somewhere or run a command by typing a few letters of its name. */
  | { kind: 'find' }
  /** What one of an agent's `/` commands opens: its context, its MCP servers, its background tasks, every command, or
   *  a panel. */
  | { kind: 'command'; agent: string; view: CommandView };

/** The views Murmello draws for an agent's own commands. */
export type CommandView = 'context' | 'mcp' | 'help' | 'tasks' | PanelName;

const KEY = 'murmello.ui.1';
/** How many notices set aside are remembered: the oldest are forgotten first, long after their agents have ended. */
const SET_ASIDE = 200;
export const SPLIT = { min: 0.25, initial: 0.56, max: 0.75 } as const;
const freshView: AgentView = {
  tab: 'changes',
  added: [],
  closed: [...startingTabs],
  lower: [],
  lowerTab: null,
  split: SPLIT.initial,
  info: false,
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

/** A route kept by an earlier run, when this one still has its page: a page taken out since opens the first instead. */
function knownRoute(route: unknown): Route | null {
  const screen = (route as { screen?: unknown } | null)?.screen;
  if (screen === 'agent') return typeof (route as { agent?: unknown }).agent === 'string' ? (route as Route) : null;
  return ['home', 'needs-you', 'machines', 'settings'].includes(screen as string) ? (route as Route) : null;
}

export function initialUI(first: Route, saved: Partial<UI> = {}): UI {
  const width = typeof saved.utilityWidth === 'number' ? saved.utilityWidth : UTILITY.initial;
  return {
    route: knownRoute(saved.route) ?? first,
    // Where one has been is not kept between runs: a window opens with nothing behind it.
    past: [],
    ahead: [],
    sidebar: saved.sidebar === 'closed' ? 'closed' : 'open',
    peek: false,
    panes: panesKept(saved.panes),
    panels: Object.fromEntries(Object.entries(saved.panels ?? {}).filter(([, shown]) => typeof shown === 'boolean')),
    narrow: false,
    utility: saved.utility !== false,
    utilityFull: false,
    utilityWidth: Math.min(UTILITY.max, Math.max(UTILITY.min, width)),
    // A view kept by an earlier version has fewer parts: it takes the rest from a fresh one.
    views: Object.fromEntries(
      Object.entries(saved.views ?? {}).map(([agent, view]) => [agent, tidy({ ...freshView, ...view })]),
    ),
    theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
    drafts: saved.drafts ?? {},
    firstDraft: typeof saved.firstDraft === 'string' ? saved.firstDraft : '',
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

/** How many folders are kept for each machine. */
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

/** Notes the folder an agent was started in on a machine: the next one starts there. */
export const rememberFolder = (machine: string, folder: string) =>
  ui.set((state) => {
    const before = state.folders[machine] ?? [];
    return {
      ...state,
      folders: { ...state.folders, [machine]: [folder, ...before.filter((each) => each !== folder)].slice(0, FOLDERS) },
    };
  });

export const ui = createStore<UI>(initialUI({ screen: 'home' }));

/** Starts the view from what was kept, on the agent to open when nothing was. */
export function restoreUI(first: Route): void {
  ui.set(initialUI(first, kept()));
  // The timers are the global ones, not the window's: a save can come due after the page it was set in has gone (a
  // test's), and then has no window to ask.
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
      firstDraft,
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
          firstDraft,
          theme,
          started,
          unseen,
          setAside,
          folders,
          panes,
          panels,
        }),
      );
    } catch {
      // No room or no storage: the arrangement simply isn't kept.
    }
  };
  ui.subscribe(() => {
    clearTimeout(saving);
    saving = setTimeout(save, 300);
  });
  // A change waits a moment to be saved, so a burst of them is saved once. A page that is closed or reloaded inside
  // that wait saves at once instead, or its last change (a theme picked just before quitting) would be lost.
  window.addEventListener('pagehide', () => {
    if (saving) save();
  });
}

export const viewOf = (state: UI, agent: string): AgentView => state.views[agent] ?? freshView;

/** A notice about an agent's folder, as it is set aside: the agent's and the time the notice was said. */
export const noticeKey = (agent: string, at: number) => `${agent}@${at}`;
/** A notice about an agent's folder is not shown again. */
export const setNoticeAside = (agent: string, at: number) =>
  ui.set((state) => {
    const key = noticeKey(agent, at);
    return state.setAside.includes(key) ? state : { ...state, setAside: [...state.setAside, key].slice(-SET_ASIDE) };
  });

/** Agents that just finished a turn: each is done and unseen, but for the one whose conversation is open. */
export function noteFinished(agents: readonly string[]): void {
  ui.set((state) => {
    const open = state.route.screen === 'agent' ? state.route.agent : null;
    const fresh = agents.filter((agent) => agent !== open && !state.unseen.includes(agent));
    return fresh.length ? { ...state, unseen: [...state.unseen, ...fresh] } : state;
  });
}

/** The conversation open now is seen: what its agent finished is no longer new. */
export function seeOpen(): void {
  ui.set((state) => {
    const route = state.route;
    if (route.screen !== 'agent' || !state.unseen.includes(route.agent)) return state;
    return { ...state, unseen: state.unseen.filter((agent) => agent !== route.agent) };
  });
}

export type Where = 'upper' | 'lower';

/** Which tabs are in which island, each in its order. */
export function tabsOf(view: AgentView): Record<Where, TabId[]> {
  const open = [...startingTabs.filter((tab) => !view.closed.includes(tab)), ...view.added];
  const lower = view.lower.filter((tab) => open.includes(tab));
  return { upper: open.filter((tab) => !lower.includes(tab)), lower };
}

/** Whether a tab can be closed: any open one, the last too, which leaves the island listing the tools again. */
export function closable(view: AgentView): boolean {
  const { upper, lower } = tabsOf(view);
  return upper.length + lower.length > 0;
}

/** Whether a tab is one this version has: the first of a kind, or another of a kind that can have more than one. A
 *  view kept by a later version may hold others. */
function known(tab: TabId): boolean {
  const kind = kindOf(tab);
  if (!(tabs as readonly string[]).includes(kind)) return false;
  return tab === kind || (numberOf(tab) > 1 && repeatable.includes(kind));
}

/** A view that holds together: only tabs this version has, each island showing one of its own, the upper island
 *  never empty, and a view with every tab closed has its starting tabs again. */
function tidy(kept: AgentView): AgentView {
  const given = kept.added.every(known) ? kept : { ...kept, added: kept.added.filter(known) };
  // With no tab open the island lists its tools (`Launcher`): a view is kept as it is.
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

/** How many screens back Back can lead. */
const TRAIL = 50;

/** Goes to a screen. The one left is where Back now leads, and nothing is ahead any more. Going to the screen one
 *  is on leaves both as they are. */
export const go = (route: Route) =>
  ui.set((state) => ({
    ...state,
    route,
    peek: false,
    utilityFull: false,
    ...(sameRoute(state.route, route) ? {} : { past: [...state.past, state.route].slice(-TRAIL), ahead: [] }),
  }));

/** Back to the screen left last, and forward again to the one gone back from. Each does nothing with nowhere to go. */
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

/** Opens the conversation a new agent starts in, the keyboard in its box: its first message makes the agent. */
export function openNewAgent(): void {
  go({ screen: 'home' });
  ui.set((state) => ({ ...state, sheet: null, replyAsked: state.replyAsked + 1 }));
}
export const setFirstDraft = (text: string) =>
  ui.set((state) => (state.firstDraft === text ? state : { ...state, firstDraft: text }));

/** An agent's name is typed over in its head, where its conversation is open; `null` when that is done. */
export const setRenaming = (agent: string | null) =>
  ui.set((state) => (state.renaming === agent ? state : { ...state, renaming: agent }));

export const openAddMachine = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'add-machine' } }));
export const openPairPhone = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'pair-phone' } }));
export const openImportCookies = () =>
  ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'import-cookies' } }));

export const setDraft = (agent: string, text: string) =>
  ui.set((state) => ({ ...state, drafts: { ...state.drafts, [agent]: text } }));

/** Puts something at the end of what is typed to an agent, from a tab or a list, and hands its reply box the keyboard. */
export function addToDraft(agent: string, piece: string): void {
  ui.set((state) => {
    const now = state.drafts[agent] ?? '';
    const joined = !now || /\s$/.test(now) ? now + piece : `${now} ${piece}`;
    return { ...state, drafts: { ...state.drafts, [agent]: joined }, replyAsked: state.replyAsked + 1 };
  });
}

/** Puts a message taken back from the queue in front of what is typed to an agent, a blank line between, and hands
 *  its reply box the keyboard. */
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

/** Keeps where an agent just started worked, for the next one. */
export const rememberStart = (started: UI['started']) => ui.set((state) => ({ ...state, started }));

export const openSettings = () => go({ screen: 'settings' });
export const setTheme = (theme: Appearance) => ui.set((state) => (state.theme === theme ? state : { ...state, theme }));
export const openFind = () => ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'find' } }));
export const openCommand = (agent: string, view: CommandView) =>
  ui.set((state) => ({ ...state, peek: false, sheet: { kind: 'command', agent, view } }));
export const closeSheet = () => ui.set((state) => (state.sheet ? { ...state, sheet: null } : state));

export const sidebarHidden = (state: UI) => state.narrow || state.sidebar === 'closed';

/** The sidebar's button: hidden, it settles the sidebar back into its column; shown, it hides it. In a window too
 *  narrow for the column it shows and hides the floating one instead. */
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

/** What a dragged agent (a sidebar row) carries: the agent's id. */
export const AGENT_DRAG = 'application/x-murmello-agent';

/** Panes kept by an earlier run, when they are whole: any other shape is forgotten. */
function panesKept(saved: unknown): Panes | null {
  const whole = (node: unknown): node is Panes => {
    if (!node || typeof node !== 'object') return false;
    const each = node as Record<string, unknown>;
    if (typeof each.agent === 'string') return true;
    return (each.dir === 'row' || each.dir === 'col') && whole(each.a) && whole(each.b);
  };
  return whole(saved) ? saved : null;
}

/** The agents in panes, from the top left. */
export const agentsIn = (node: Panes): string[] =>
  'agent' in node ? [node.agent] : [...agentsIn(node.a), ...agentsIn(node.b)];

/** The panes on screen: those kept when they hold the agent shown, else that agent alone. */
export function panesOf(panes: Panes | null, route: Route): Panes | null {
  if (route.screen !== 'agent') return null;
  return panes && agentsIn(panes).includes(route.agent) ? panes : { agent: route.agent };
}

/** The agents the window shows now, side by side. */
export const agentsShown = (state: UI): string[] => {
  const panes = panesOf(state.panes, state.route);
  return panes ? agentsIn(panes) : [];
};

/** The panes with an agent's taken out, the space it had given to its neighbour. */
function without(node: Panes, agent: string): Panes | null {
  if ('agent' in node) return node.agent === agent ? null : node;
  const a = without(node.a, agent);
  const b = without(node.b, agent);
  if (!a) return b;
  if (!b) return a;
  return { ...node, a, b };
}

/** Opens an agent at one side of another's pane, splitting it in two. One already open moves there. The panes glide
 *  to their new places (`glided`). */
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

/** Closes an agent's pane; when it was the one shown, the first left is shown instead. The panes left glide to
 *  their new places (`glided`). */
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

/** Whether an agent's utility panel is shown. */
export const panelShown = (state: UI, agent: string): boolean => state.panels[agent] ?? state.utility;

/** Shows an agent's utility panel. */
const showPanel = (agent: string) =>
  ui.set((state) => (panelShown(state, agent) ? state : { ...state, panels: { ...state.panels, [agent]: true } }));

/** Shows or hides an agent's utility panel (the agent shown's when none is named); away from agents, the one Home has. */
export function toggleUtility(agent?: string): void {
  ui.set((state) => {
    const whose = agent ?? (state.route.screen === 'agent' ? state.route.agent : null);
    if (!whose) return { ...state, utility: !state.utility, utilityFull: false };
    const shown = !panelShown(state, whose);
    return { ...state, panels: { ...state.panels, [whose]: shown }, utilityFull: false };
  });
}

/** The utility panel alone in its pane, or back beside the conversation; an agent named is shown first. */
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

/** Shows a tab in whichever island it is in, opening it first when it is not open. In the island of tabs, Info steps
 *  aside for it. */
export function showTab(agent: string, tab: TabId): void {
  showPanel(agent);
  change(agent, (view) => {
    const closed = view.closed.filter((each) => each !== tab);
    const added = starting(tab) || view.added.includes(tab) ? view.added : [...view.added, tab];
    return view.lower.includes(tab)
      ? { ...view, added, closed, lowerTab: tab }
      : { ...view, added, closed, tab, info: false };
  });
}

/** Opens a tab without showing it: after the tabs open, the one shown staying in front. */
export function addTab(agent: string, tab: TabId): void {
  change(agent, (view) => ({
    ...view,
    added: starting(tab) || view.added.includes(tab) ? view.added : [...view.added, tab],
    closed: view.closed.filter((each) => each !== tab),
  }));
}

/** The tab another of a kind opens as: numbered after the highest of its kind open, or with none of its kind open (or a
 *  kind that has one tab only), the first. */
export function anotherOf(view: AgentView, kind: TabKind): TabId {
  const { upper, lower } = tabsOf(view);
  const mine = [...upper, ...lower].filter((tab) => kindOf(tab) === kind);
  return repeatable.includes(kind) && mine.length ? `${kind}-${Math.max(...mine.map(numberOf)) + 1}` : kind;
}

/** Opens another tab of a kind that can have more than one, after the tabs open, and shows it. With none of its kind
 *  open, the first opens again. The answer is the tab shown. */
export function openAnother(agent: string, kind: TabKind): TabId {
  const tab = anotherOf(viewOf(ui.get(), agent), kind);
  showTab(agent, tab);
  return tab;
}

/** The Terminal tab a key for the terminal speaks to: the one shown, else the first one open, else the first, which
 *  opens again. */
export function terminalTabOf(view: AgentView): TabId {
  if (kindOf(view.tab) === 'terminal') return view.tab;
  if (view.lowerTab && kindOf(view.lowerTab) === 'terminal') return view.lowerTab;
  const { upper, lower } = tabsOf(view);
  return [...upper, ...lower].find((tab) => kindOf(tab) === 'terminal') ?? 'terminal';
}

/** Closes a tab, wherever it is. The last one open stays. */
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

/** Puts a tab in the other island and shows it there. The last tab of the upper island stays where it is. */
export function moveTab(agent: string, tab: TabId, to: Where): void {
  change(agent, (view) => {
    const { upper, lower } = tabsOf(view);
    if (to === 'lower')
      return upper.includes(tab) && upper.length > 1 ? { ...view, lower: [...lower, tab], lowerTab: tab } : view;
    return lower.includes(tab) ? { ...view, lower: lower.filter((each) => each !== tab), tab, info: false } : view;
  });
}

export const setSplit = (agent: string, share: number) => change(agent, (view) => ({ ...view, split: share }));

export function toggleInfo(agent: string): void {
  const opening = !viewOf(ui.get(), agent).info;
  if (opening) showPanel(agent);
  change(agent, (view) => ({ ...view, info: opening }));
}

export const closeInfo = (agent: string) => change(agent, (view) => (view.info ? { ...view, info: false } : view));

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

/** The first time an agent's changes are looked at with a file to show, that file is open; never again after, so
 *  files the person folded stay folded. */
export function openFirstFile(agent: string, path: string): void {
  if (viewOf(ui.get(), agent).changesSeen) return;
  change(agent, (view) => ({
    ...view,
    changesSeen: true,
    openFiles: view.openFiles.length ? view.openFiles : [path],
  }));
}
