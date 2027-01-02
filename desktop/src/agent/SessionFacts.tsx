import { cx, Icon, shownStatus } from '../kit.tsx';
import { agentKinds } from '../model/agent-kinds.ts';
import { awayWords, nowWords, programOf } from '../model/fleet.ts';
import { lostSessions } from '../model/lost-sessions.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { showTab, ui } from '../model/ui.ts';
import { useWorld } from '../world.tsx';
import { DevServers } from './DevServers.tsx';
import { StackedOn } from './StackedOn.tsx';

export function SessionFacts({ agent }: { agent: Agent }) {
  const kinds = useStore(agentKinds, (state) => state);
  const unseen = useStore(ui, (state) => state.unseen.includes(agent.id));
  const shown = shownStatus(agent.status, unseen);
  const lost = useStore(lostSessions, (agents) => agents.includes(agent.id));
  const unreached = useWorld((world) => awayWords(world.machines.find((each) => each.id === agent.machine)));
  const away = unreached ?? (lost ? 'Connecting again' : null);
  const asks = Boolean(agent.waitingEgress?.length || agent.waitingSandbox);
  return (
    <div className="session-facts">
      <span className="chip">
        <span className="clip">{programOf(agent, kinds)}</span>
      </span>
      {agent.branchedFrom && !agent.guest ? (
        <span
          className="chip"
          data-tip={
            agent.branchedFrom.over
              ? 'They no longer reach it, so it was stopped. What it made is still here.'
              : 'It runs on this computer with its sign-in. You can stop it.'
          }
        >
          {agent.branchedFrom.over ? 'Was a teammate’s' : 'Started by a teammate'}
        </span>
      ) : null}
      {agent.stackedOn ? <StackedOn on={agent.stackedOn} /> : null}
      {agent.sandboxed && agent.guest ? (
        <span className="chip">
          <Icon name="lock" size="sm" />
          Sandboxed
        </span>
      ) : agent.sandboxed ? (
        <button
          type="button"
          className={cx('chip', asks && 'asks')}
          data-tip={asks ? 'It asks for more than its sandbox allows' : 'See what it may reach'}
          onClick={() => showTab(agent.id, 'sandbox')}
        >
          <Icon name="lock" size="sm" />
          Sandboxed
        </button>
      ) : null}
      {agent.guest || away ? null : <DevServers agent={agent} />}
      {away ? (
        <small>{away}</small>
      ) : shown === 'failed' ? null : (
        <small className={`is-${shown}`}>{nowWords(agent, shown)}</small>
      )}
    </div>
  );
}
