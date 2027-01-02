import { cx, Icon, shownStatus } from '../kit.tsx';
import { agentKinds } from '../model/agent-kinds.ts';
import { nowWords, programOf } from '../model/fleet.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { showTab, ui } from '../model/ui.ts';
import { StackedOn } from './StackedOn.tsx';

export function SessionFacts({ agent }: { agent: Agent }) {
  const kinds = useStore(agentKinds, (state) => state);
  const unseen = useStore(ui, (state) => state.unseen.includes(agent.id));
  const shown = shownStatus(agent.status, unseen);
  const asks = Boolean(agent.waitingEgress?.length || agent.waitingSandbox);
  return (
    <div className="session-facts">
      <span className="chip">
        <span className="clip">{programOf(agent, kinds)}</span>
      </span>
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
      {shown === 'failed' ? null : <small className={`is-${shown}`}>{nowWords(agent, shown)}</small>}
    </div>
  );
}
