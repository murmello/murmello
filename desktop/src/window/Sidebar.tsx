import {
  type DragEvent,
  Fragment,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { AgentMark, cx, Icon, IconButton, Keys, toneClass } from '../kit.tsx';
import { openContextMenu } from '../lib/ContextMenu.tsx';
import { shiftedShortcut, shortcut } from '../lib/keys.ts';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { useNow } from '../lib/time.ts';
import { webPage } from '../lib/web.ts';
import { agentKinds } from '../model/agent-kinds.ts';
import { removalWords } from '../model/archived.ts';
import {
  agentList,
  type GroupBy,
  groupAgents,
  groupings,
  groupsOf,
  programOf,
  repositoriesWords,
  toggleGroup,
  waitsOf,
} from '../model/fleet.ts';
import { useStore } from '../model/store.ts';
import type { Agent, EndedAgent } from '../model/types.ts';
import {
  AGENT_DRAG,
  go,
  goBack,
  goForward,
  openFind,
  type Route,
  sameRoute,
  setPeek,
  sidebarHidden,
  sidebarList,
  startFrom,
  startMenu,
  startOn,
  toggleSidebar,
  ui,
} from '../model/ui.ts';
import { agentMenu, archivedMenu } from '../screens/Ending.tsx';
import { Starter } from '../screens/Starter.tsx';
import { useReached, useSource, useWorld } from '../world.tsx';
import { AppMark } from './AppMark.tsx';
import { Logo } from './Logo.tsx';

let leaving = 0;
const peek = {
  onPointerEnter: ({ pointerType }: PointerEvent) => {
    if (pointerType === 'touch') return;
    window.clearTimeout(leaving);
    setPeek(true);
  },
  onPointerLeave: ({ pointerType }: PointerEvent) => {
    if (pointerType === 'touch') return;
    window.clearTimeout(leaving);
    leaving = window.setTimeout(() => setPeek(false), 220);
  },
};

export function Corner() {
  const hidden = useStore(ui, sidebarHidden);
  const back = useStore(ui, (state) => state.past.length > 0);
  const forward = useStore(ui, (state) => state.ahead.length > 0);
  return (
    <div className="chrome">
      <span className="lights-room" aria-hidden="true" />
      <span className="mark-room">{hidden ? null : <AppMark />}</span>
      <IconButton
        icon="sidebar"
        label={hidden ? 'Show the sidebar' : 'Hide the sidebar'}
        keys={shortcut('B')}
        aria-pressed={!hidden}
        onClick={toggleSidebar}
        {...peek}
      />
      <IconButton icon="left" label="Back" keys={shortcut('[')} aria-disabled={!back} onClick={goBack} />
      <IconButton icon="right" label="Forward" keys={shortcut(']')} aria-disabled={!forward} onClick={goForward} />
    </div>
  );
}

export function CornerPlace() {
  return (
    <div className="chrome place" aria-hidden="true">
      <span className="lights-room" />
      <span className="mark-room">
        <span className="brand-btn">
          <Logo />
        </span>
      </span>
      <span className="ib" />
      <span className="ib" />
      <span className="ib" />
    </div>
  );
}

function FootButton({ to, icon, label, keys }: { to: Route; icon: string; label: string; keys?: string }) {
  const on = useStore(ui, (state) => state.route.screen === to.screen);
  return (
    <IconButton
      icon={icon}
      label={label}
      on={on}
      aria-current={on ? 'page' : undefined}
      {...(keys ? { keys } : {})}
      onClick={() => go(on ? { screen: 'home' } : to)}
    />
  );
}

function NewAgentRow() {
  const open = useStore(startMenu, (state) => state);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = menu.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState !== 'closed') return;
      startMenu.set(false);
      startFrom.set(null);
      startOn.set(null);
    };
    node.addEventListener('toggle', toggled);
    return () => {
      node.removeEventListener('toggle', toggled);
      startMenu.set(false);
    };
  }, []);
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node) return;
    showAsPopover(node, open);
    if (!open || !button.current) return;
    placeBy(node, button.current);
    node.querySelector<HTMLElement>('[role=menuitem]')?.focus();
  }, [open]);
  return (
    <>
      <button
        type="button"
        className={cx('row new', open && 'on')}
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => startMenu.set(!open)}
      >
        <Icon name="new" />
        <span>New agent</span>
        <Keys keys={shortcut('N')} />
      </button>
      <div className="menu picks starter-menu" ref={menu} popover="auto" hidden={!open}>
        {open ? <Starter id="start-menu" done={() => startMenu.set(false)} /> : null}
      </div>
    </>
  );
}

function Row({
  to,
  icon,
  children,
  className,
  menu,
  keys,
  agent,
}: {
  to: Route;
  agent?: string;
  icon?: string;
  children: ReactNode;
  className?: string;
  menu?: (event: MouseEvent) => void;
  keys?: string;
}) {
  const on = useStore(ui, (state) => sameRoute(state.route, to));
  return (
    <button
      type="button"
      className={cx('row', on && 'on', className)}
      data-screen={to.screen}
      aria-current={on ? 'page' : undefined}
      onClick={() => go(on ? { screen: 'home' } : to)}
      onContextMenu={menu}
      {...(agent
        ? {
            draggable: true,
            onDragStart: (event: DragEvent) => {
              event.dataTransfer.setData(AGENT_DRAG, agent);
              event.dataTransfer.effectAllowed = 'copy';
            },
          }
        : {})}
    >
      {icon ? <Icon name={icon} /> : null}
      {children}
      {keys ? <Keys keys={keys} /> : null}
    </button>
  );
}

function AgentRow({ agent, by, twin }: { agent: Agent; by: GroupBy; twin: boolean }) {
  const kinds = useStore(agentKinds, (state) => state);
  const machine = useWorld((world) =>
    world.machines.length > 1 ? world.machines.find((each) => each.id === agent.machine)?.name : undefined,
  );
  const reached = useReached(agent.machine);
  const repository = repositoriesWords(agent);
  const where = machine && by !== 'machine' ? machine : repository;
  const about = [programOf(agent, kinds), where, ...(twin && agent.worktree && agent.branch ? [agent.branch] : [])];
  return (
    <Row
      to={{ screen: 'agent', agent: agent.id }}
      agent={agent.id}
      className="two"
      menu={(event) => agentMenu(event, agent)}
    >
      <AgentMark status={agent.status} agent={agent.id} why={agent.failure} asleep={!reached} />
      <span>
        <b>{agent.name}</b>
        <small>{about.join(' · ')}</small>
      </span>
    </Row>
  );
}

function AgentGroups({ agents }: { agents: Agent[] }) {
  const { by, closed } = useStore(agentList, (state) => state);
  const machines = useWorld((world) => world.machines);
  const unseen = useStore(ui, (state) => state.unseen);
  const names = new Map<string, number>();
  for (const { name } of agents) names.set(name, (names.get(name) ?? 0) + 1);
  return groupsOf(agents, by, machines, unseen).map((group) => {
    const shut = closed.includes(group.id);
    return (
      <Fragment key={group.id}>
        {group.name ? (
          <button type="button" className="nav-group" aria-expanded={!shut} onClick={() => toggleGroup(group.id)}>
            <Icon name={shut ? 'right' : 'down'} size="sm" />
            <span className="clip">{group.name}</span>
            <em>{group.agents.length}</em>
          </button>
        ) : null}
        {shut
          ? null
          : group.agents.map((agent) => (
              <AgentRow agent={agent} by={by} twin={(names.get(agent.name) ?? 0) > 1} key={agent.id} />
            ))}
      </Fragment>
    );
  });
}

function ArchivedRow({ agent, now }: { agent: EndedAgent; now: number }) {
  const source = useSource();
  const removal = removalWords(agent, now);
  return (
    <Row
      to={{ screen: 'agent', agent: agent.id }}
      className="archived"
      menu={(event) => archivedMenu(event, agent, source)}
    >
      <AgentMark asleep />
      <span>{agent.name}</span>
      {removal ? (
        <em className={cx(agent.holds && 'held')} data-tip={removal.whole}>
          {removal.short}
        </em>
      ) : null}
    </Row>
  );
}

const GROUP = 'group:';

function AgentsHeading({ archived, live, ended }: { archived: boolean; live: number; ended: number }) {
  const { by } = useStore(agentList, (state) => state);
  if (!live && !ended) return null;
  const choose = (event: MouseEvent) =>
    openContextMenu(
      event,
      'Show',
      [
        ...(ended
          ? [
              { id: 'active', name: 'Agents', icon: 'agents', note: String(live), checked: !archived },
              { id: 'archived', name: 'Archived', icon: 'archive', note: String(ended), checked: archived },
              'line' as const,
            ]
          : []),
        ...groupings.map((each) => ({
          id: `${GROUP}${each.id}`,
          name: each.name,
          checked: !archived && by === each.id,
        })),
      ],
      (id) => {
        const grouping = groupings.find((each) => `${GROUP}${each.id}` === id);
        if (grouping) groupAgents(grouping.id);
        sidebarList.set(id === 'archived' ? 'archived' : 'active');
        return undefined;
      },
    );
  return (
    <h6>
      <button type="button" className="nav-filter" aria-haspopup="menu" onClick={choose}>
        <span>{archived ? 'Archived' : 'Agents'}</span>
        <Icon name="down" size="sm" />
      </button>
    </h6>
  );
}

function AgentList({ agents }: { agents: Agent[] }) {
  const ended = useWorld((world) => world.ended);
  const chosen = useStore(sidebarList, (state) => state);
  const shown = useStore(ui, (state) => (state.route.screen === 'agent' ? state.route.agent : null));
  const now = useNow();
  const archived = chosen === 'archived' && ended.length > 0;
  const opened = archived ? [] : ended.filter((agent) => agent.id === shown);
  return (
    <>
      <AgentsHeading archived={archived} live={agents.length} ended={ended.length} />
      {archived ? (
        ended.map((agent) => <ArchivedRow agent={agent} now={now} key={agent.id} />)
      ) : (
        <AgentGroups agents={agents} />
      )}
      {opened.map((agent) => (
        <ArchivedRow agent={agent} now={now} key={agent.id} />
      ))}
    </>
  );
}

export function Sidebar() {
  const agents = useWorld((world) => world.agents);
  const machines = useWorld((world) => world.machines).filter((each) => !each.guest);
  const needing = agents.reduce((count, agent) => count + waitsOf(agent).length, 0);
  const reached = machines.filter((machine) => machine.state === 'ready').length;

  return (
    <aside className="side">
      <div className="side-in" {...peek}>
        <div className="side-top under-corner" />
        <nav className="nav" aria-label="What is running">
          <div className="nav-top">
            <NewAgentRow />
            <button type="button" className="row find" aria-label="Search or run a command" onClick={openFind}>
              <Icon name="search" />
              <span>Search</span>
              <Keys keys={shortcut('K')} />
            </button>
            <Row to={{ screen: 'home' }} icon="list">
              <span>Overview</span>
            </Row>
            <Row to={{ screen: 'needs-you' }} icon="inbox" keys={shiftedShortcut('Y')}>
              <span>Needs you</span>
              {needing ? <em className={toneClass('you')}>{needing}</em> : null}
            </Row>
            <Row to={{ screen: 'machines' }} icon="machines" keys={shiftedShortcut('M')}>
              <span>Machines</span>
              {machines.length > 1 ? (
                <em>{reached < machines.length ? `${reached} of ${machines.length}` : machines.length}</em>
              ) : null}
            </Row>
            {webPage()?.Team ? (
              <Row to={{ screen: 'team' }} icon="team">
                <span>Team</span>
              </Row>
            ) : null}
          </div>
          <div className="nav-list">
            <AgentList agents={agents} />
          </div>
        </nav>
        <div className="side-foot">
          <FootButton to={{ screen: 'settings' }} icon="gear" label="Settings" keys={shortcut(',')} />
          <FootButton to={{ screen: 'profiles' }} icon="profiles" label="Agent profiles" keys={shiftedShortcut('L')} />
        </div>
      </div>
    </aside>
  );
}
