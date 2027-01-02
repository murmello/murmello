import { IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import type { Agent } from '../model/types.ts';
import { go } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { Section } from './SandboxSection.tsx';

const MOST = 20;
const SEARCHED_FROM = 8;
const NONE: string[] = [];

export function LinkedAgents({
  agent,
  confined,
  sending,
  change,
}: {
  agent: Agent;
  confined: boolean;
  sending: boolean;
  change: (work: Promise<void>) => void;
}) {
  const source = useSource().sandbox;
  const agents = useWorld((world) => world.agents);
  const ended = useWorld((world) => world.ended);
  const reads = agent.reads ?? NONE;
  const others = agents.filter(
    (each) => each.machine === agent.machine && each.id !== agent.id && !reads.includes(each.id),
  );
  const link = (to: string[]) => change(source.link(agent.id, to));
  return (
    <Section
      title="Linked agents"
      about={
        reads.length
          ? 'It can read where these are and what they changed, and nothing else of them. They can’t read it back.'
          : 'None. Link one to let this agent read what that one changed.'
      }
    >
      <ul className="sb-rows">
        {reads.map((id) => {
          const live = agents.find((each) => each.id === id);
          const name = live?.name ?? ended.find((each) => each.id === id)?.name ?? id;
          return (
            <li key={id}>
              <button
                type="button"
                className="link clip"
                data-tip={`Open ${name}`}
                onClick={() => go({ screen: 'agent', agent: id })}
              >
                {name}
              </button>
              <span className="mono grow clip">{live?.branch}</span>
              {live ? null : <small>Archived</small>}
              <IconButton
                icon="x"
                small
                label={`Stop it reading ${name}`}
                disabled={sending}
                onClick={() => link(reads.filter((each) => each !== id))}
              />
            </li>
          );
        })}
      </ul>
      {reads.length && agent.command && !confined ? (
        <small className="sb-note">
          If it had no link when it started, archive it and start it again to use these.
        </small>
      ) : null}
      {others.length && reads.length < MOST ? (
        <Picker
          label="Link an agent"
          says="Link an agent"
          value={null}
          icon="plus"
          disabled={sending}
          {...(others.length > SEARCHED_FROM ? { search: 'Find an agent' } : {})}
          options={others.map((each) => ({
            id: each.id,
            name: each.name,
            icon: 'agents',
            ...(each.branch ? { note: each.branch } : {}),
          }))}
          onPick={(id) => link([...reads, id])}
        />
      ) : null}
    </Section>
  );
}
