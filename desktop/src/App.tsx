import { useEffect } from 'react';
import type { Command } from '../shell/bridge.ts';
import { AgentScreen } from './agent/AgentScreen.tsx';
import { CommandSheets } from './agent/CommandSheets.tsx';
import { PictureView } from './agent/PictureView.tsx';
import { cx } from './kit.tsx';
import { ContextMenus } from './lib/ContextMenu.tsx';
import { installKeys, type PageKey } from './lib/keys.ts';
import { shell } from './lib/shell.ts';
import { installSwipe } from './lib/swipe.ts';
import { applyTheme } from './lib/theme.ts';
import { Toasts } from './lib/toast.tsx';
import { installTooltips } from './lib/tooltip.ts';
import { openShell } from './model/run-in-shell.ts';
import type { Source } from './model/source.ts';
import { useStore } from './model/store.ts';
import { askTerminal } from './model/terminal-panes.ts';
import {
  closeSheet,
  closeTab,
  go,
  goBack,
  goForward,
  kindOf,
  noteFinished,
  openFind,
  openNewAgent,
  openSettings,
  panelShown,
  type Route,
  seeOpen,
  setNarrow,
  showTab,
  sidebarHidden,
  tabsOf,
  terminalTabOf,
  toggleInfo,
  toggleSidebar,
  toggleUtility,
  toggleUtilityFull,
  ui,
  viewOf,
} from './model/ui.ts';
import { AddMachineSheet } from './screens/AddMachineSheet.tsx';
import { AgentProfiles } from './screens/AgentProfiles.tsx';
import { EndingAsks } from './screens/Ending.tsx';
import { Find } from './screens/Find.tsx';
import { Home } from './screens/Home.tsx';
import { ImportCookiesSheet } from './screens/ImportCookiesSheet.tsx';
import { Machines } from './screens/Machines.tsx';
import { NeedsYou } from './screens/NeedsYou.tsx';
import { PairPhoneSheet } from './screens/PairPhoneSheet.tsx';
import { Settings } from './screens/Settings.tsx';
import { useKeptPages } from './utility/WebPane.tsx';
import { Corner, CornerPlace, Sidebar } from './window/Sidebar.tsx';
import { TopBar } from './window/TopBar.tsx';
import { useSource } from './world.tsx';

/** Under this width there is no room for a sidebar column: the sidebar only floats over the page. */
const NARROW = '(max-width: 1099px)';

function run(command: Command): void {
  const { route, sheet } = ui.get();
  // Search opens over anything and its key closes it again. While something else is open over the window, the
  // window under it is left as it is.
  if (command === 'find') {
    if (sheet?.kind === 'find') closeSheet();
    else openFind();
    return;
  }
  if (command === 'settings') {
    if (sheet) closeSheet();
    openSettings();
    return;
  }
  if (sheet) return;
  if (command === 'toggle-sidebar') toggleSidebar();
  else if (command === 'toggle-utility') toggleUtility();
  else if (command === 'toggle-info') {
    if (route.screen === 'agent') toggleInfo(route.agent);
  } else if (command === 'new-agent') openNewAgent();
  else if (command === 'back') goBack();
  else if (command === 'forward') goForward();
}

function tabAt(place: number): void {
  const state = ui.get();
  if (state.route.screen !== 'agent' || state.sheet) return;
  // Counted across the upper island's tabs, then the lower one's.
  const { upper, lower } = tabsOf(viewOf(state, state.route.agent));
  const tab = [...upper, ...lower][place - 1];
  if (tab) showTab(state.route.agent, tab);
}

/** Puts the keyboard in Files' search field once the Files tab is drawn. */
function intoFilesSearch(tries = 10): void {
  const field = document.querySelector<HTMLInputElement>('.p-files .finder input');
  if (field) field.focus();
  else if (tries > 0) window.setTimeout(() => intoFilesSearch(tries - 1), 30);
}

/** One of the agent page's keys (`PageKey`), acted on where it can be: whether it was. */
function pageKey(key: PageKey, source: Source): boolean {
  const state = ui.get();
  if (state.sheet) return false;
  // The pages kept apart from any agent, from anywhere.
  if (key === 'machines' || key === 'needs-you' || key === 'profiles') {
    go({ screen: key });
    return true;
  }
  if (state.route.screen !== 'agent') return false;
  const agent = state.route.agent;
  const view = viewOf(state, agent);
  const { upper, lower } = tabsOf(view);
  const all = [...upper, ...lower];
  switch (key) {
    case 'next-tab':
    case 'previous-tab': {
      const next = all[(all.indexOf(view.tab) + (key === 'next-tab' ? 1 : all.length - 1)) % all.length];
      if (next) showTab(agent, next);
      return Boolean(next);
    }
    case 'new-shell': {
      // A Terminal tab of its own; with none open, the first opens again, with the shell that is always there.
      if (all.some((tab) => kindOf(tab) === 'terminal')) openShell(source, agent);
      else showTab(agent, terminalTabOf(view));
      return true;
    }
    case 'close-tab': {
      // Only a tab of the utility island in view; with nothing to close, the window closes as it would.
      if (!panelShown(state, agent)) return false;
      if (kindOf(view.tab) === 'terminal') {
        askTerminal(agent, view.tab, 'end');
        return true;
      }
      closeTab(agent, view.tab);
      const left = tabsOf(viewOf(ui.get(), agent));
      return left.upper.length + left.lower.length < all.length;
    }
    case 'full-size':
      toggleUtilityFull();
      return true;
    case 'find-files':
      showTab(agent, 'files');
      intoFilesSearch();
      return true;
    case 'show-changes':
      showTab(agent, 'changes');
      return true;
    case 'show-web':
      showTab(agent, 'web');
      return true;
    case 'show-pr':
      showTab(agent, 'pr');
      return true;
    case 'show-issues':
      showTab(agent, 'issues');
      return true;
    case 'show-workspace':
      showTab(agent, 'workspace');
      return true;
  }
  return false;
}

/** Which agents finish a turn while the person is elsewhere (`noteFinished`), and that opening one's conversation sees
 *  what it finished (`seeOpen`). A turn finishes when an agent goes from working to idle. */
function useFinished(source: Source): void {
  useEffect(() => {
    const statuses = () => new Map(source.world.get().agents.map((agent) => [agent.id, agent.status]));
    let before = statuses();
    const heard = () => {
      const now = statuses();
      const finished = [...now]
        .filter(([agent, status]) => status === 'idle' && before.get(agent) === 'working')
        .map(([agent]) => agent);
      before = now;
      if (finished.length) noteFinished(finished);
    };
    seeOpen();
    const stops = [source.world.subscribe(heard), ui.subscribe(seeOpen)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [source]);
}

/** What the shell knows about the window, as classes on the page's root for the stylesheet to read. */
function useWindow(source: Source): void {
  useEffect(() => {
    const root = document.documentElement;
    const around = shell();
    const stops = [
      installTooltips(),
      installKeys({ command: run, tab: tabAt, page: (key) => pageKey(key, source) }),
      // Two fingers swept on a trackpad go back and forward, as in Safari.
      installSwipe((way) => run(way)),
    ];

    // A mouse with buttons at its side goes back and forward with them, as it does in a browser.
    const aside = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      run(event.button === 3 ? 'back' : 'forward');
    };
    window.addEventListener('mouseup', aside);
    stops.push(() => window.removeEventListener('mouseup', aside));

    // The theme is the page's own setting: put on now, and again whenever it is changed.
    let theme = ui.get().theme;
    applyTheme(theme);
    stops.push(
      ui.subscribe(() => {
        if (ui.get().theme === theme) return;
        theme = ui.get().theme;
        applyTheme(theme);
      }),
    );

    const narrow = window.matchMedia(NARROW);
    const narrowed = () => setNarrow(narrow.matches);
    narrowed();
    narrow.addEventListener('change', narrowed);
    stops.push(() => narrow.removeEventListener('change', narrowed));

    if (around) {
      root.classList.add('in-shell');
      root.classList.toggle('mac-shell', around.platform === 'darwin');
      const show = (state: { fullScreen: boolean; focused: boolean }) => {
        root.classList.toggle('full-screen', state.fullScreen);
        root.classList.toggle('inactive', !state.focused);
      };
      void around.windowState().then(show);
      stops.push(around.onWindowState(show), around.onCommand(run));
    }
    return () => {
      for (const stop of stops) stop();
    };
  }, [source]);
}

function Screen({ route }: { route: Route }) {
  switch (route.screen) {
    case 'home':
      return <Home />;
    case 'agent':
      return <AgentScreen id={route.agent} />;
    case 'needs-you':
      return <NeedsYou />;
    case 'machines':
      return <Machines />;
    case 'settings':
      return <Settings />;
    case 'profiles':
      return <AgentProfiles />;
  }
}

export function App() {
  const source = useSource();
  useWindow(source);
  useFinished(source);
  useKeptPages();
  const hidden = useStore(ui, sidebarHidden);
  const peek = useStore(ui, (state) => state.peek);
  const route = useStore(ui, (state) => state.route);
  return (
    <div className={cx('win', hidden && 'side-closed', hidden && peek && 'side-peek')}>
      <Corner />
      <Sidebar />
      <main className="stage">
        <TopBar />
        <Screen route={route} />
      </main>
      <CornerPlace />
      <AddMachineSheet />
      <PairPhoneSheet />
      <ImportCookiesSheet />
      <Find />
      <CommandSheets />
      <EndingAsks />
      <PictureView />
      <ContextMenus />
      <Toasts />
    </div>
  );
}
