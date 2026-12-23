import type { DragEvent, MouseEvent, ReactNode } from 'react';
import { AgentMark, cx, Icon, IconButton, Keys, toneClass } from '../kit.tsx';
import { openContextMenu } from '../lib/ContextMenu.tsx';
import { shiftedShortcut, shortcut } from '../lib/keys.ts';
import { useNow } from '../lib/time.ts';
import { removalWords } from '../model/archived.ts';
import { useStore } from '../model/store.ts';
import type { Agent, EndedAgent } from '../model/types.ts';
import {
  AGENT_DRAG,
  go,
  goBack,
  goForward,
  openFind,
  openNewAgent,
  type Route,
  sameRoute,
  setPeek,
  sidebarHidden,
  sidebarList,
  toggleSidebar,
  ui,
} from '../model/ui.ts';
import { agentMenu, archivedMenu } from '../screens/Ending.tsx';
import { useSource, useWorld } from '../world.tsx';
import { AppMark } from './AppMark.tsx';
import { Wordmark } from './Wordmark.tsx';

let leaving = 0;
const peek = {
  onPointerEnter: () => {
    window.clearTimeout(leaving);
    setPeek(true);
  },
  onPointerLeave: () => {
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
          <Wordmark />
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
  const on = useStore(ui, (state) => state.route.screen === 'home');
  return (
    <button
      type="button"
      className={cx('row new', on && 'on')}
      aria-current={on ? 'page' : undefined}
      onClick={() => openNewAgent()}
    >
      <Icon name="new" />
      <span>New agent</span>
      <Keys keys={shortcut('N')} />
    </button>
  );
}

function Row({
  to,
  icon,
  children,
  sub,
  className,
  menu,
  keys,
  agent,
}: {
  to: Route;
  agent?: string;
  icon?: string;
  children: ReactNode;
  sub?: boolean;
  className?: string;
  menu?: (event: MouseEvent) => void;
  keys?: string;
}) {
  const on = useStore(ui, (state) => sameRoute(state.route, to));
  return (
    <button
      type="button"
      className={cx('row', sub && 'sub', on && 'on', className)}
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

const whereabouts = (agent: Agent) =>
  (agent.worktree && agent.branch) || (agent.folder.split('/').filter(Boolean).at(-1) ?? agent.folder);

function AgentRow({ agent, twin }: { agent: Agent; twin: boolean }) {
  return (
    <Row to={{ screen: 'agent', agent: agent.id }} sub agent={agent.id} menu={(event) => agentMenu(event, agent)}>
      <AgentMark status={agent.status} agent={agent.id} />
      <span>{agent.name}</span>
      {twin ? <em className="where">{whereabouts(agent)}</em> : null}
    </Row>
  );
}

function ArchivedRow({ agent, now }: { agent: EndedAgent; now: number }) {
  const source = useSource();
  const removal = removalWords(agent, now);
  return (
    <Row
      to={{ screen: 'agent', agent: agent.id }}
      sub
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

function AgentsHeading({ archived, live, ended }: { archived: boolean; live: number; ended: number }) {
  if (!ended) return live ? <h6>Agents</h6> : null;
  const choose = (event: MouseEvent) =>
    openContextMenu(
      event,
      'Show',
      [
        { id: 'active', name: 'Agents', icon: 'agents', note: String(live), checked: !archived },
        { id: 'archived', name: 'Archived', icon: 'archive', note: String(ended), checked: archived },
      ],
      (id) => {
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
      {archived
        ? ended.map((agent) => <ArchivedRow agent={agent} now={now} key={agent.id} />)
        : agents.map((agent) => (
            <AgentRow
              agent={agent}
              twin={agents.some((each) => each !== agent && each.name === agent.name)}
              key={agent.id}
            />
          ))}
      {opened.map((agent) => (
        <ArchivedRow agent={agent} now={now} key={agent.id} />
      ))}
    </>
  );
}

export function Sidebar() {
  const agents = useWorld((world) => world.agents);
  const needing = agents.reduce(
    (count, agent) =>
      count +
      (agent.status === 'needs-you' && !agent.waitingTerminals?.length ? 1 : 0) +
      (agent.waitingTerminals?.length ?? 0),
    0,
  );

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
            <Row to={{ screen: 'needs-you' }} icon="inbox" keys={shiftedShortcut('Y')}>
              <span>Needs you</span>
              {needing ? <em className={toneClass('you')}>{needing}</em> : null}
            </Row>
          </div>
          <div className="nav-list">
            <AgentList agents={agents} />
          </div>
        </nav>
        <div className="side-foot">
          <FootButton to={{ screen: 'settings' }} icon="gear" label="Settings" keys={shortcut(',')} />
          <FootButton to={{ screen: 'profiles' }} icon="profiles" label="Agent profiles" keys={shiftedShortcut('L')} />
          <FootButton to={{ screen: 'machines' }} icon="machines" label="Machines" keys={shiftedShortcut('M')} />
        </div>
      </div>
    </aside>
  );
}
