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
import { offersTab, webPage } from './lib/web.ts';
import { offersComputer } from './model/computer-access.ts';
import { openShell } from './model/run-in-shell.ts';
import type { Source } from './model/source.ts';
import { useStore } from './model/store.ts';
import { askTerminal } from './model/terminal-panes.ts';
import {
  addTab,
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
  setPeek,
  setPhone,
  showTab,
  sidebarHidden,
  type TabKind,
  tabsOf,
  terminalTabOf,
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

const NARROW = '(max-width: 1099px)';
const PHONE = '(max-width: 640px)';

function run(command: Command): void {
  const { sheet } = ui.get();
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
  else if (command === 'new-agent') openNewAgent();
  else if (command === 'back') goBack();
  else if (command === 'forward') goForward();
}

function tabAt(place: number): void {
  const state = ui.get();
  if (state.route.screen !== 'agent' || state.sheet) return;
  const { upper, lower } = tabsOf(viewOf(state, state.route.agent));
  const tab = [...upper, ...lower][place - 1];
  if (tab) showTab(state.route.agent, tab);
}

function intoFilesSearch(tries = 10): void {
  const field = document.querySelector<HTMLInputElement>('.p-files .finder input');
  if (field) field.focus();
  else if (tries > 0) window.setTimeout(() => intoFilesSearch(tries - 1), 30);
}

function pageKey(key: PageKey, source: Source): boolean {
  const state = ui.get();
  if (state.sheet) return false;
  if (key === 'machines' || key === 'needs-you' || key === 'profiles') {
    go({ screen: key });
    return true;
  }
  if (state.route.screen !== 'agent') return false;
  const agent = state.route.agent;
  const view = viewOf(state, agent);
  const { upper, lower } = tabsOf(view);
  const all = [...upper, ...lower];
  const shown = source.world.get().agents.find((each) => each.id === agent);
  const offers = (tab: TabKind) => offersTab(tab, shown);
  switch (key) {
    case 'next-tab':
    case 'previous-tab': {
      const next = all[(all.indexOf(view.tab) + (key === 'next-tab' ? 1 : all.length - 1)) % all.length];
      if (next) showTab(agent, next);
      return Boolean(next);
    }
    case 'new-shell': {
      if (!offers('terminal')) return false;
      if (all.some((tab) => kindOf(tab) === 'terminal')) openShell(source, agent);
      else showTab(agent, terminalTabOf(view));
      return true;
    }
    case 'close-tab': {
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
      if (!offers('web')) return false;
      showTab(agent, 'web');
      return true;
    case 'show-computer': {
      if (!shown || !offers('computer') || !offersComputer(shown)) return false;
      showTab(agent, 'computer');
      return true;
    }
    case 'show-pr':
      if (!offers('pr')) return false;
      showTab(agent, 'pr');
      return true;
    case 'show-issues':
      if (!offers('issues')) return false;
      showTab(agent, 'issues');
      return true;
    case 'show-workspace':
      if (!offers('workspace')) return false;
      showTab(agent, 'workspace');
      return true;
  }
  return false;
}

function useFinished(source: Source): void {
  useEffect(() => {
    const statuses = () =>
      new Map(source.world.get().agents.map((agent) => [agent.id, agent.starting ? null : agent.status]));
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

function useComputerTabs(source: Source): void {
  useEffect(() => {
    let before = new Set<string>();
    const heard = () => {
      const now = new Set<string>();
      for (const { id, computer } of source.world.get().agents) {
        if (!computer) continue;
        if (before.has(id)) now.add(id);
        else if (computer.state === 'working' || computer.state === 'asking') {
          now.add(id);
          addTab(id, 'computer');
        }
      }
      before = now;
    };
    heard();
    return source.world.subscribe(heard);
  }, [source]);
}

function useWindow(source: Source): void {
  useEffect(() => {
    const root = document.documentElement;
    const around = shell();
    const stops = [
      installTooltips(),
      installKeys({ command: run, tab: tabAt, page: (key) => pageKey(key, source) }),
      installSwipe((way) => run(way)),
    ];

    const aside = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      run(event.button === 3 ? 'back' : 'forward');
    };
    window.addEventListener('mouseup', aside);
    stops.push(() => window.removeEventListener('mouseup', aside));

    let theme = ui.get().theme;
    applyTheme(theme);
    stops.push(
      ui.subscribe(() => {
        if (ui.get().theme === theme) return;
        theme = ui.get().theme;
        applyTheme(theme);
      }),
    );

    for (const [query, tell] of [
      [window.matchMedia(NARROW), setNarrow],
      [window.matchMedia(PHONE), setPhone],
    ] as const) {
      const changed = () => tell(query.matches);
      changed();
      query.addEventListener('change', changed);
      stops.push(() => query.removeEventListener('change', changed));
    }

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

function TeamScreen() {
  const Team = webPage()?.Team;
  return Team ? <Team /> : <Home />;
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
    case 'team':
      return <TeamScreen />;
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
  useComputerTabs(source);
  useKeptPages();
  const hidden = useStore(ui, sidebarHidden);
  const peek = useStore(ui, (state) => state.peek);
  const phone = useStore(ui, (state) => state.phone);
  const route = useStore(ui, (state) => state.route);
  return (
    <div className={cx('win', hidden && 'side-closed', hidden && peek && 'side-peek')}>
      <Corner />
      <Sidebar />
      {phone && peek ? <div className="side-shade" aria-hidden="true" onPointerDown={() => setPeek(false)} /> : null}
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
