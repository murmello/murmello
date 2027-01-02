import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cx, Icon, IconButton, Light, type Tone, useDismiss } from '../kit.tsx';
import { shiftedShortcut, shortcut } from '../lib/keys.ts';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { capture } from '../lib/pointer.ts';
import { offersTab } from '../lib/web.ts';
import { useOffersComputer } from '../model/computer-access.ts';
import { openShell } from '../model/run-in-shell.ts';
import { useStore } from '../model/store.ts';
import { keepShell, keptShells, shellsOf } from '../model/terminal-panes.ts';
import type { Agent, Workspace } from '../model/types.ts';
import {
  type AgentView,
  addTab,
  tabs as allTabs,
  anotherOf,
  closable,
  closeTab,
  kindOf,
  moveTab,
  numberOf,
  openAnother,
  panelShown,
  SPLIT,
  setSplit,
  showTab,
  type TabId,
  type TabKind,
  tabsOf,
  toggleUtilityFull,
  ui,
  viewOf,
  type Where,
} from '../model/ui.ts';
import { PanelRoom } from '../window/PanelButton.tsx';
import { useSource, useWorld } from '../world.tsx';
import { ChangesPane } from './ChangesPane.tsx';
import { ComputerPane } from './ComputerPane.tsx';
import { FilesPane } from './FilesPane.tsx';
import { IssuesPane } from './IssuesPane.tsx';
import { MENU_ROWS, menuKeys } from './menu-keys.ts';
import { PullRequestPane } from './PullRequestPane.tsx';
import { SandboxPane } from './SandboxPane.tsx';
import { TerminalPane } from './TerminalPane.tsx';
import { WebPane } from './WebPane.tsx';
import { WorkspacePane } from './WorkspacePane.tsx';

interface TabLook {
  name: string;
  icon: string;
  about: string;
}

export const tabLooks: Record<TabKind, TabLook> = {
  changes: { name: 'Changes', icon: 'changes', about: 'What the agent changed, file by file' },
  terminal: { name: 'Terminal', icon: 'terminal', about: "The agent's shells and what runs in them" },
  web: { name: 'Web', icon: 'web', about: "A page from the agent's dev server" },
  computer: { name: 'Computer use', icon: 'cursor', about: 'What the agent does in your Mac’s apps, live' },
  files: { name: 'Files', icon: 'folder', about: "The agent's folder" },
  pr: { name: 'Pull request', icon: 'pr', about: "The branch's checks and reviews, and merging it" },
  sandbox: { name: 'Sandbox', icon: 'lock', about: 'What the agent may reach, and what it asked for' },
  issues: { name: 'Issues', icon: 'issues', about: 'Your Linear or Jira issues, to give the agent' },
  workspace: { name: 'Workspace agent', icon: 'chat', about: 'A chat with the agent that directs your agents' },
};

export function lookOf(tab: TabId): TabLook {
  const look = tabLooks[kindOf(tab)];
  const number = numberOf(tab);
  return number > 1 ? { ...look, name: `${look.name} ${number}` } : look;
}

function light(
  agent: Agent,
  tab: TabKind,
  workspace: Workspace,
  shell: string | null,
): { tone: Tone; says: string } | null {
  if (tab === 'sandbox' && agent.waitingEgress?.length)
    return { tone: 'you', says: `It wants to reach ${agent.waitingEgress[0]?.host}` };
  if (tab === 'sandbox' && agent.waitingSandbox) return { tone: 'you', says: 'Its repository asks for more' };
  if (tab === 'computer' && agent.computer?.state === 'asking')
    return { tone: 'you', says: `It asks to use ${agent.computer.app}` };
  if (tab === 'computer' && agent.computer?.state === 'working')
    return { tone: 'working', says: `It works in ${agent.computer.app}` };
  if (tab === 'terminal' && workspace.terminals.some((terminal) => terminal.program && terminal.id === shell))
    return { tone: 'working', says: 'A program is working' };
  return null;
}

function AddMenu({ agent, open, close }: { agent: Agent; open: TabId[]; close: () => void }) {
  const source = useSource();
  const { offered } = useOffersComputer(agent);
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = menu.current;
    const button = node?.parentElement?.querySelector('button');
    if (!node || !button) return;
    showAsPopover(node, true);
    placeBy(node, button);
    node.querySelector<HTMLElement>(MENU_ROWS)?.focus();
  }, []);
  const item = (icon: string, name: string, about: string, run: () => void) => (
    <button
      type="button"
      className="mi"
      role="menuitem"
      key={name}
      onClick={() => {
        close();
        run();
      }}
    >
      <Icon name={icon} />
      <span className="grow">
        <b>{name}</b>
        <small>{about}</small>
      </span>
    </button>
  );
  const more = allTabs.filter((kind) => !open.includes(kind) && offersTab(kind) && (kind !== 'computer' || offered));
  const opened = new Set(open.map(kindOf));
  const again = [
    opened.has('terminal')
      ? item('terminal', 'Terminal', 'A new shell, in a Terminal tab of its own', () => openShell(source, agent.id))
      : null,
    opened.has('web')
      ? item('web', 'Web page', "Another page, or another of the agent's servers", () => openAnother(agent.id, 'web'))
      : null,
    opened.has('files')
      ? item('folder', 'Files', "Another look at the agent's folder, beside the first", () =>
          openAnother(agent.id, 'files'),
        )
      : null,
  ].filter(Boolean);
  return (
    <div className="menu addmenu" role="menu" aria-label="Add a tab" ref={menu} onKeyDown={menuKeys} popover="manual">
      {more.length && again.length ? <h3>Open</h3> : null}
      {more.map((tab) =>
        item(tabLooks[tab].icon, tabLooks[tab].name, tabLooks[tab].about, () => showTab(agent.id, tab)),
      )}
      {again.length ? <h3>Open another</h3> : null}
      {again}
    </div>
  );
}

const tools: { kind: TabKind; keys: () => string }[] = [
  { kind: 'workspace', keys: () => shiftedShortcut('K') },
  { kind: 'changes', keys: () => shiftedShortcut('G') },
  { kind: 'terminal', keys: () => shortcut('T') },
  { kind: 'web', keys: () => shiftedShortcut('B') },
  { kind: 'computer', keys: () => shiftedShortcut('U') },
  { kind: 'files', keys: () => shiftedShortcut('F') },
  { kind: 'pr', keys: () => shiftedShortcut('P') },
  { kind: 'sandbox', keys: () => '' },
  { kind: 'issues', keys: () => shiftedShortcut('I') },
];

export function Launcher({ agent }: { agent: Agent | null }) {
  const { offered } = useOffersComputer(agent);
  const [menu, setMenu] = useState(false);
  const corner = useRef<HTMLDivElement>(null);
  useDismiss(corner, menu, () => setMenu(false));
  const shown = tools.filter(({ kind }) => offersTab(kind) && (kind !== 'computer' || offered));
  return (
    <div className="ustack">
      <section className="isle uisle upper launcher" aria-label="Utility panel">
        <header className="ih">
          {agent ? (
            <div className="anchor" ref={corner}>
              <IconButton
                icon="addtab"
                label="Add a tab"
                on={menu}
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              />
              {menu ? <AddMenu agent={agent} open={[]} close={() => setMenu(false)} /> : null}
            </div>
          ) : null}
          <span className="grow" />
          <PanelRoom />
        </header>
        <div className="launch">
          <ul aria-label={agent ? 'Open a tool' : 'The tools an agent has'}>
            {shown.map(({ kind, keys }) => (
              <li key={kind}>
                <button
                  type="button"
                  className="row"
                  disabled={!agent}
                  {...(agent ? {} : { 'data-tip': 'Start an agent to open it' })}
                  onClick={() => agent && showTab(agent.id, kind)}
                >
                  <Icon name={tabLooks[kind].icon} />
                  <span>{tabLooks[kind].name}</span>
                  {keys() ? <kbd className="keys">{keys()}</kbd> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

interface Drag {
  tab: TabId;
  from: Where;
  over: Where | null;
}

const SLOP = 5;
const BELOW = 0.42;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function dropBox(from: Where, upper: Box, lower: Box | null): Box {
  if (from === 'lower') return upper;
  if (lower) return lower;
  return {
    left: upper.left,
    right: upper.right,
    bottom: upper.bottom,
    top: upper.bottom - (upper.bottom - upper.top) * BELOW,
  };
}

function useTabDrag(agent: string, stack: RefObject<HTMLDivElement | null>, upperCount: number) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const ghost = useRef<HTMLSpanElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);
  const ending = useRef<((drop: boolean) => void) | null>(null);
  useEffect(() => () => ending.current?.(false), []);
  const place = () => {
    if (ghost.current)
      ghost.current.style.transform = `translate(${at.current.x + 10}px, ${at.current.y + 8}px) rotate(-2deg)`;
  };
  useLayoutEffect(place);

  const grab = (event: PointerEvent<HTMLElement>, tab: TabId, from: Where) => {
    if (event.button !== 0 || (from === 'upper' && upperCount < 2)) return;
    const handle = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    const to: Where = from === 'upper' ? 'lower' : 'upper';
    let live = false;
    let over: Where | null = null;
    dragged.current = false;
    capture(handle, event.pointerId);

    const aim = (x: number, y: number): Where | null => {
      const islands = stack.current?.querySelectorAll<HTMLElement>(':scope > .uisle');
      const first = islands?.[0];
      if (!first) return null;
      const box = dropBox(from, first.getBoundingClientRect(), islands[1]?.getBoundingClientRect() ?? null);
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? to : null;
    };
    const moved = (move: globalThis.PointerEvent) => {
      at.current = { x: move.clientX, y: move.clientY };
      if (!live && Math.hypot(move.clientX - start.x, move.clientY - start.y) < SLOP) return;
      const now = aim(move.clientX, move.clientY);
      if (!live || now !== over) {
        live = true;
        dragged.current = true;
        over = now;
        setDrag({ tab, from, over });
      }
      place();
    };
    const end = (drop: boolean) => {
      ending.current = null;
      handle.removeEventListener('pointermove', moved);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      if (!live) return;
      setDrag(null);
      if (drop && over) moveTab(agent, tab, over);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (pressed: globalThis.KeyboardEvent) => {
      if (pressed.key !== 'Escape') return;
      pressed.stopPropagation();
      end(false);
    };
    handle.addEventListener('pointermove', moved);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    ending.current = end;
  };

  const endedDrag = () => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };

  return { drag, ghost, grab, endedDrag };
}

interface IslandProps {
  agent: Agent;
  workspace: Workspace;
  view: AgentView;
  where: Where;
  tabs: TabId[];
  split: boolean;
  shown: boolean;
  drag: Drag | null;
  grab: (event: PointerEvent<HTMLElement>, tab: TabId, from: Where) => void;
  endedDrag: () => boolean;
  first: number;
  shells: Map<string, string | null>;
}

function TabIsland({
  agent,
  workspace,
  view,
  where,
  tabs,
  split,
  shown,
  drag,
  grab,
  endedDrag,
  first,
  shells,
}: IslandProps) {
  const full = useStore(
    ui,
    (state) => state.utilityFull && state.route.screen === 'agent' && state.route.agent === agent.id,
  );
  const source = useSource();
  const [menu, setMenu] = useState(false);
  const corner = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const shut = (tab: TabId) => {
    const shell = kindOf(tab) === 'terminal' ? shells.get(tab) : null;
    if (shell) source.closeTerminal(agent.id, shell);
    closeTab(agent.id, tab);
  };
  useDismiss(corner, menu, () => setMenu(false));
  const [unseen, setUnseen] = useState<TabId[]>([]);
  const [listing, setListing] = useState(false);
  const overflowCorner = useRef<HTMLDivElement>(null);
  useDismiss(overflowCorner, listing, () => {
    const corner = overflowCorner.current;
    if (corner?.contains(document.activeElement)) corner.querySelector('button')?.focus();
    setListing(false);
  });
  useLayoutEffect(() => {
    if (listing) overflowCorner.current?.querySelector<HTMLElement>(`.tabs-more ${MENU_ROWS}`)?.focus();
  }, [listing]);

  const upper = where === 'upper';
  const tab = (upper ? view.tab : view.lowerTab) ?? tabs[0];

  const order = tabs.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: revealed again when the tabs change
  useLayoutEffect(() => {
    const row = strip.current;
    if (!row) return;
    const count = () => {
      const out = [...row.querySelectorAll<HTMLElement>('[data-tab]')]
        .filter((each) => {
          const box = each.parentElement;
          if (!box) return false;
          return (
            box.offsetLeft < row.scrollLeft - 1 ||
            box.offsetLeft + box.offsetWidth > row.scrollLeft + row.clientWidth + 1
          );
        })
        .map((each) => each.dataset.tab as TabId);
      setUnseen((was) => (was.join() === out.join() ? was : out));
    };
    const reveal = () => {
      const box = row.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.parentElement;
      if (box) {
        if (box.offsetLeft < row.scrollLeft) row.scrollLeft = box.offsetLeft;
        else if (box.offsetLeft + box.offsetWidth > row.scrollLeft + row.clientWidth)
          row.scrollLeft = box.offsetLeft + box.offsetWidth - row.clientWidth;
      }
      count();
    };
    reveal();
    const resized = new ResizeObserver(reveal);
    resized.observe(row);
    row.addEventListener('scroll', count, { passive: true });
    return () => {
      resized.disconnect();
      row.removeEventListener('scroll', count);
    };
  }, [tab, order]);

  if (!tab) return null;
  const canClose = closable(view);

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const named = (event.target as HTMLElement).dataset.tab as TabId | undefined;
    if ((event.key === 'Delete' || event.key === 'Backspace') && named && canClose) {
      event.preventDefault();
      shut(named);
      requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus());
      return;
    }
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
    if (!next) return;
    showTab(agent.id, next);
    strip.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  const pane = (each: TabId) => {
    switch (kindOf(each)) {
      case 'changes':
        return (
          <ChangesPane
            agent={agent}
            workspace={workspace}
            open={view.openFiles}
            key={`${each} ${workspace.at ?? ''}`}
          />
        );
      case 'terminal':
        return (
          <TerminalPane
            agent={agent}
            workspace={workspace}
            showing={shown && tab === each}
            tab={each}
            shell={shells.get(each) ?? null}
            key={each}
          />
        );
      case 'web':
        return <WebPane agent={agent} showing={shown && tab === each} first={each === 'web'} tab={each} key={each} />;
      case 'computer':
        return <ComputerPane agent={agent} showing={shown && tab === each} key={each} />;
      case 'files':
        return <FilesPane agent={agent} tab={each} key={each} />;
      case 'pr':
        return (
          <PullRequestPane
            agent={agent}
            repository={workspace.at}
            showing={shown && tab === each}
            key={`${each} ${workspace.at ?? ''}`}
          />
        );
      case 'sandbox':
        return <SandboxPane agent={agent} showing={shown && tab === each} key={each} />;
      case 'issues':
        return <IssuesPane agent={agent} showing={shown && tab === each} key={each} />;
      case 'workspace':
        return <WorkspacePane showing={shown && tab === each} key={each} />;
    }
  };

  const moving = drag ? lookOf(drag.tab).name : '';
  const drop = !drag
    ? null
    : upper && drag.from === 'upper' && !split
      ? { whole: false, says: `Drop here to open ${moving} below` }
      : upper && drag.from === 'lower'
        ? { whole: true, says: `Drop here to put ${moving} back with these tabs` }
        : !upper && drag.from === 'upper'
          ? { whole: true, says: `Drop here to open ${moving} here` }
          : null;

  const unseenList = unseen.length ? (
    <div className="anchor" ref={overflowCorner}>
      <IconButton
        icon="right"
        className="tabs-more-btn"
        label={`${unseen.length} more tab${unseen.length === 1 ? '' : 's'}`}
        on={listing}
        aria-haspopup="menu"
        aria-expanded={listing}
        onClick={() => setListing(!listing)}
      />
      {listing ? (
        <div className="menu tabs-more" role="menu" aria-label="Tabs that don’t fit" onKeyDown={menuKeys}>
          {unseen.map((each) => {
            const look = lookOf(each);
            return (
              <button
                key={each}
                type="button"
                className={cx('mi', each === tab && 'on')}
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setListing(false);
                  showTab(agent.id, each);
                }}
              >
                <Icon name={look.icon} />
                <span className="grow">{look.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <section
      className={cx('isle uisle', where, `t-${kindOf(tab)}`)}
      aria-label={upper ? 'Utility panel' : 'Utility panel, lower island'}
    >
      <header className={cx('ih', upper && full && 'under-corner')}>
        <div
          className="tabs"
          role="tablist"
          aria-label={upper ? 'What the utility island shows' : 'What the lower island shows'}
          ref={strip}
          onKeyDown={keys}
          onWheel={(event) => {
            if (strip.current && Math.abs(event.deltaY) > Math.abs(event.deltaX))
              strip.current.scrollLeft += event.deltaY;
          }}
        >
          {tabs.map((each, index) => {
            const look = lookOf(each);
            const on = each === tab;
            const lit = light(agent, kindOf(each), workspace, shells.get(each) ?? null);
            const place = first + index;
            return (
              <span className="tabbox" key={each}>
                <button
                  type="button"
                  role="tab"
                  data-tab={each}
                  className={cx('tab', on && 'on', drag?.tab === each && 'hole')}
                  aria-selected={on}
                  aria-label={look.name}
                  tabIndex={on ? 0 : -1}
                  data-tip={look.name}
                  data-keys={place < 9 ? shortcut(String(place + 1)) : undefined}
                  onClick={() => {
                    if (!endedDrag()) showTab(agent.id, each);
                  }}
                  onPointerDown={(event) => grab(event, each, where)}
                  onAuxClick={canClose ? (event) => event.button === 1 && shut(each) : undefined}
                >
                  <Icon name={look.icon} />
                  <span className="tl">{look.name}</span>
                  {each === 'changes' && workspace.changes.length ? <em>{workspace.changes.length}</em> : null}
                  <span className="tend">{lit ? <Light tone={lit.tone} says={lit.says} /> : null}</span>
                </button>
                {canClose ? (
                  <button
                    type="button"
                    className="tclose"
                    tabIndex={-1}
                    aria-label={`Close ${look.name}`}
                    data-tip={`Close ${look.name}`}
                    onClick={() => shut(each)}
                  >
                    <Icon name="x" size="sm" />
                  </button>
                ) : null}
              </span>
            );
          })}
        </div>
        {upper ? (
          <>
            {unseenList}
            <div className="anchor" ref={corner}>
              <IconButton
                icon="addtab"
                label="Add a tab"
                on={menu}
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              />
              {menu ? (
                <AddMenu
                  agent={agent}
                  open={[...tabsOf(view).upper, ...tabsOf(view).lower]}
                  close={() => setMenu(false)}
                />
              ) : null}
            </div>
            <span className="grow" />
            <IconButton
              icon="expand"
              label={full ? 'Back beside the conversation' : 'Open full size'}
              on={full}
              aria-pressed={full}
              onClick={() => toggleUtilityFull(agent.id)}
            />
            <PanelRoom />
          </>
        ) : (
          <>
            {unseenList}
            <span className="grow" />
            <IconButton
              icon="up"
              label={`Put ${lookOf(tab).name} back with the other tabs`}
              onClick={() => moveTab(agent.id, tab, 'upper')}
            />
          </>
        )}
      </header>

      {tabs.map((each) => (
        <div className="tabslot" hidden={each !== tab} key={each}>
          {pane(each)}
        </div>
      ))}
      {drop ? (
        <div className={cx('dropzone', drop.whole && 'whole', drag?.over && 'aim')} aria-hidden="true">
          {drop.says}
        </div>
      ) : null}
    </section>
  );
}

export function UtilityIsland({ agent }: { agent: Agent }) {
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const view = useStore(ui, (state) => viewOf(state, agent.id));
  const shown = useStore(ui, (state) => panelShown(state, agent.id));
  const stack = useRef<HTMLDivElement>(null);
  const { upper, lower } = tabsOf(view);
  const { offered, known } = useOffersComputer(agent);
  useEffect(() => {
    if (known && !offered) closeTab(agent.id, 'computer');
  }, [agent.id, known, offered]);
  const { drag, ghost, grab, endedDrag } = useTabDrag(agent.id, stack, upper.length);
  const present = workspace?.terminals.map((each) => each.id).join(' ') ?? '';
  useEffect(() => {
    const there = new Set(present.split(' '));
    const { upper: top, lower: bottom } = tabsOf(viewOf(ui.get(), agent.id));
    for (const tab of [...top, ...bottom].filter((each) => kindOf(each) === 'terminal')) {
      const [front, ...others] = keptShells(agent.id, tab).filter((id) => there.has(id));
      if (!front || !others.length) continue;
      keepShell(agent.id, tab, front);
      for (const shell of others) {
        const another = anotherOf(viewOf(ui.get(), agent.id), 'terminal');
        keepShell(agent.id, another, shell);
        addTab(agent.id, another);
      }
    }
  }, [agent.id, present]);
  if (!upper.length && !lower.length) return <Launcher agent={agent} />;
  if (!workspace) return null;

  const share = (event: PointerEvent<HTMLDivElement>) => {
    const node = stack.current;
    if (!node || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const box = node.getBoundingClientRect();
    let now = view.split;
    capture(handle, event.pointerId);
    node.classList.add('sharing');
    const moved = (move: globalThis.PointerEvent) => {
      now = Math.min(SPLIT.max, Math.max(SPLIT.min, (move.clientY - box.top) / box.height));
      node.style.setProperty('--split', String(now));
    };
    const done = () => {
      handle.removeEventListener('pointermove', moved);
      handle.removeEventListener('pointerup', done);
      handle.removeEventListener('pointercancel', done);
      node.classList.remove('sharing');
      setSplit(agent.id, now);
    };
    handle.addEventListener('pointermove', moved);
    handle.addEventListener('pointerup', done);
    handle.addEventListener('pointercancel', done);
  };
  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' ? -0.04 : event.key === 'ArrowDown' ? 0.04 : 0;
    if (!step) return;
    event.preventDefault();
    setSplit(agent.id, view.split + step);
  };

  const terminalTabs = [...upper, ...lower]
    .filter((tab) => kindOf(tab) === 'terminal')
    .sort((a, b) => numberOf(a) - numberOf(b));
  const shells = shellsOf(
    agent.id,
    terminalTabs,
    workspace.terminals.map((each) => each.id),
  );
  const common = { agent, workspace, view, split: lower.length > 0, shown, drag, grab, endedDrag, shells };
  return (
    <div className={cx('ustack', drag && 'dragging')} ref={stack} style={{ '--split': view.split } as CSSProperties}>
      <TabIsland {...common} where="upper" tabs={upper} first={0} />
      {lower.length ? (
        <>
          <div
            className="vresizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label="How the two islands share the height"
            aria-valuemin={Math.round(SPLIT.min * 100)}
            aria-valuemax={Math.round(SPLIT.max * 100)}
            aria-valuenow={Math.round(view.split * 100)}
            tabIndex={0}
            onPointerDown={share}
            onDoubleClick={() => setSplit(agent.id, SPLIT.initial)}
            onKeyDown={nudge}
          />
          <TabIsland {...common} where="lower" tabs={lower} first={upper.length} />
        </>
      ) : null}
      {drag
        ? createPortal(
            <span className="ghost" ref={ghost} aria-hidden="true">
              <Icon name={lookOf(drag.tab).icon} />
              {lookOf(drag.tab).name}
            </span>,
            document.body,
          )
        : null}
    </div>
  );
}
