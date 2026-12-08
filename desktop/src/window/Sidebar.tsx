import type { DragEvent, MouseEvent, ReactNode } from 'react';
import { cx, Face, Icon, IconButton, Keys, toneClass } from '../kit.tsx';
import { shiftedShortcut, shortcut } from '../lib/keys.ts';
import { useNow } from '../lib/time.ts';
import { removalWords } from '../model/archived.ts';
import { createStore, useStore } from '../model/store.ts';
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
  toggleSidebar,
  ui,
} from '../model/ui.ts';
import { agentMenu, archivedMenu } from '../screens/Ending.tsx';
import { useSource, useWorld } from '../world.tsx';
import { AppMark } from './AppMark.tsx';
import { Wordmark } from './Wordmark.tsx';

/** The hidden sidebar floats over the page while the pointer is on its button or on the sidebar itself, and waits a
 *  moment after the pointer leaves, so crossing the gap between the two doesn't drop it. */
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

/** The window's own corner: room for the traffic lights, Murmello's mark and name beside them while the sidebar is
 *  shown, the sidebar's button, and Back and Forward through the screens visited. Those leave with the sidebar,
 *  so the corner over a page is no wider than before; the rest stays put. Back and Forward stay where the keyboard can
 *  reach them with nowhere to lead, so that pressing one to its end does not drop the keyboard's place. */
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

/** The corner's place, told to the window a second time: empty boxes where its buttons are, written after
 *  everything the window is dragged by, so that none of it takes the buttons' presses (`app.css` says why). */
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

/** One of the sidebar foot's glyphs that leads to a page: lit while that page is shown, whatever part of it. */
function FootButton({ to, icon, label, keys }: { to: Route; icon: string; label: string; keys?: string }) {
  const on = useStore(ui, (state) => state.route.screen === to.screen);
  // A second press on the page shown puts it away: nothing is picked.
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

/** New agent: the page with nothing picked, where a new agent's first message is typed. Marked while it is shown. */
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
  /** The agent it opens: dragged onto a conversation, it opens beside it. */
  agent?: string;
  icon?: string;
  children: ReactNode;
  sub?: boolean;
  className?: string;
  menu?: (event: MouseEvent) => void;
  /** Its shortcut, shown at its end while the pointer is on it. */
  keys?: string;
}) {
  const on = useStore(ui, (state) => sameRoute(state.route, to));
  return (
    <button
      type="button"
      className={cx('row', sub && 'sub', on && 'on', className)}
      data-screen={to.screen}
      aria-current={on ? 'page' : undefined}
      // A second press on the page shown puts it away: nothing is picked.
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

function AgentRow({ agent }: { agent: Agent }) {
  return (
    <Row to={{ screen: 'agent', agent: agent.id }} sub agent={agent.id} menu={(event) => agentMenu(event, agent)}>
      <Face tint={agent.face} status={agent.status} agent={agent.id} />
      <span>{agent.name}</span>
    </Row>
  );
}

/** Whether the archived agents are listed under their row: folded away until the person asks for them. */
const archivedOpen = createStore(false);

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
      <Face tint={agent.face} asleep />
      <span>{agent.name}</span>
      {removal ? (
        <em className={cx(agent.holds && 'held')} data-tip={removal.whole}>
          {removal.short}
        </em>
      ) : null}
    </Row>
  );
}

/** The archived agents, at the end of the list: one row that counts them, and each of them under it while it is
 *  open. The one whose page is shown is listed whether or not it is. */
function Archived() {
  const ended = useWorld((world) => world.ended);
  const open = useStore(archivedOpen, (state) => state);
  const shown = useStore(ui, (state) => (state.route.screen === 'agent' ? state.route.agent : null));
  const now = useNow();
  if (!ended.length) return null;
  const listed = open ? ended : ended.filter((agent) => agent.id === shown);
  return (
    <>
      <button type="button" className="row archived-head" aria-expanded={open} onClick={() => archivedOpen.set(!open)}>
        <Icon name="archive" />
        <span>Archived</span>
        <em>{ended.length}</em>
        <Icon name={open ? 'down' : 'right'} size="sm" />
      </button>
      {listed.map((agent) => (
        <ArchivedRow agent={agent} now={now} key={agent.id} />
      ))}
    </>
  );
}

export function Sidebar() {
  const agents = useWorld((world) => world.agents);
  // Each thing that waits, as the inbox counts: an agent's question, and each of its shells that waits.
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
          {/* Only the agents scroll: what is above them stays, however many there are. */}
          <div className="nav-top">
            <NewAgentRow />
            <button type="button" className="row find" aria-label="Search or run a command" onClick={openFind}>
              <Icon name="search" />
              <span>Search</span>
              <Keys keys={shortcut('K')} />
            </button>
            <Row to={{ screen: 'needs-you' }} icon="inbox" keys={shiftedShortcut('Y')}>
              <span>Needs you</span>
              {/* A count like every other here, in the tone of what needs you. */}
              {needing ? <em className={toneClass('you')}>{needing}</em> : null}
            </Row>
          </div>
          <div className="nav-list">
            {agents.length ? <h6>Agents</h6> : null}
            {agents.map((agent) => (
              <AgentRow agent={agent} key={agent.id} />
            ))}
            <Archived />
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
