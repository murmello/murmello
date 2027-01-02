import { Icon } from '../kit.tsx';
import { go } from '../model/ui.ts';
import { useWorld } from '../world.tsx';

export function StackedOn({ on }: { on: string }) {
  const name = useWorld((world) => [...world.agents, ...world.ended].find(({ id }) => id === on)?.name ?? null);
  if (name === null) {
    return (
      <span className="chip stacked-on" data-tip="It started from the work of an agent that has been deleted">
        <Icon name="branch" size="sm" />
        <span className="clip">From a deleted agent</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="chip stacked-on"
      data-tip={`It started from ${name}’s work. Open ${name}`}
      onClick={() => go({ screen: 'agent', agent: on })}
    >
      <Icon name="branch" size="sm" />
      <span className="clip">{`From ${name}`}</span>
    </button>
  );
}
