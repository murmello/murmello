import { useState } from 'react';
import { AgentMark, cx, Icon, Light, type ShownStatus, shownStatus, statusWords } from '../kit.tsx';
import { ago, useNow } from '../lib/time.ts';
import { agentKinds } from '../model/agent-kinds.ts';
import { nowWords, programOf, repositoriesOf, repositoriesWords, stateOrder } from '../model/fleet.ts';
import { useStore } from '../model/store.ts';
import type { Agent, Machine } from '../model/types.ts';
import { go, openAddMachine, ui } from '../model/ui.ts';
import { useWorld } from '../world.tsx';
import { agentMenu } from './Ending.tsx';
import { stateTones, stateWords } from './Machines.tsx';

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function MachineTile({ machine }: { machine: Machine }) {
  const running = useWorld((world) => world.agents.filter((agent) => agent.machine === machine.id).length);
  const ready = machine.state === 'ready';
  return (
    <button
      type="button"
      className={cx('fleet-machine', !ready && 'away')}
      data-tip={machine.problem ?? undefined}
      onClick={() => go({ screen: 'machines' })}
    >
      <Icon name={machine.kind === 'this' ? 'mac' : 'machines'} />
      <span>
        <b>{machine.name}</b>
        <small>
          <Light tone={stateTones[machine.state]} />
          {ready ? (running ? counted(running, 'agent') : 'Nothing running') : stateWords[machine.state]}
        </small>
      </span>
    </button>
  );
}

export function MachineTiles() {
  const machines = useWorld((world) => world.machines).filter((each) => !each.guest);
  return (
    <div className="fleet-machines" role="group" aria-label="Machines">
      {machines.map((machine) => (
        <MachineTile machine={machine} key={machine.id} />
      ))}
      <button type="button" className="fleet-machine add" onClick={openAddMachine}>
        <Icon name="plus" />
        <span>
          <b>Add a machine</b>
          <small>Server, Mac or VM</small>
        </span>
      </button>
    </div>
  );
}

function AgentLine({ agent, shown, now }: { agent: Agent; shown: ShownStatus; now: number }) {
  const kinds = useStore(agentKinds, (state) => state);
  const machine = useWorld((world) => world.machines.find((each) => each.id === agent.machine)?.name ?? '');
  return (
    <li>
      <button
        type="button"
        className={cx('fleet-row', `is-${shown}`)}
        onClick={() => go({ screen: 'agent', agent: agent.id })}
        onContextMenu={(event) => agentMenu(event, agent)}
      >
        <AgentMark status={agent.status} agent={agent.id} why={agent.failure} />
        <span className="fleet-what">
          <b>{agent.name}</b>
          <small>{nowWords(agent, shown)}</small>
        </span>
        <span className="fleet-program">{programOf(agent, kinds)}</span>
        <span className="fleet-machine-name">{machine}</span>
        <span className="fleet-where" data-tip={repositoriesOf(agent).join(', ')}>
          <span>{repositoriesWords(agent)}</span>
          {agent.branch ? <small className="mono">{agent.branch}</small> : null}
        </span>
        <span className="fleet-box">
          {agent.sandboxed ? <Icon name="lock" size="sm" /> : null}
          {agent.sandboxed ? <span className="sr">Sandboxed</span> : null}
        </span>
        <time>{agent.changedAt === undefined ? '' : ago(agent.changedAt, now)}</time>
      </button>
    </li>
  );
}

export function AgentTable() {
  const agents = useWorld((world) => world.agents);
  const unseen = useStore(ui, (state) => state.unseen);
  const now = useNow();
  const [only, setOnly] = useState<ShownStatus | null>(null);
  const lines = agents
    .map((agent) => ({ agent, shown: shownStatus(agent.status, unseen.includes(agent.id)) }))
    .sort(
      (a, b) =>
        stateOrder.indexOf(a.shown) - stateOrder.indexOf(b.shown) ||
        (b.agent.changedAt ?? 0) - (a.agent.changedAt ?? 0),
    );
  const states = stateOrder
    .map((state) => ({ state, count: lines.filter(({ shown }) => shown === state).length }))
    .filter(({ count }) => count);
  const chosen = states.some(({ state }) => state === only) ? only : null;
  return (
    <section className="fleet-agents" aria-label="Agents">
      <div className="fleet-states" role="group" aria-label="Show only">
        <button type="button" className={cx(!chosen && 'on')} aria-pressed={!chosen} onClick={() => setOnly(null)}>
          All <em>{lines.length}</em>
        </button>
        {states.map(({ state, count }) => (
          <button
            type="button"
            className={cx(chosen === state && 'on', `is-${state}`)}
            aria-pressed={chosen === state}
            key={state}
            onClick={() => setOnly(chosen === state ? null : state)}
          >
            {statusWords[state]} <em>{count}</em>
          </button>
        ))}
      </div>
      <ul>
        {lines
          .filter(({ shown }) => !chosen || shown === chosen)
          .map(({ agent, shown }) => (
            <AgentLine agent={agent} shown={shown} now={now} key={agent.id} />
          ))}
      </ul>
    </section>
  );
}
