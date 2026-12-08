import { useState } from 'react';
import { Button } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import type { Agent } from '../model/types.ts';
import { go, setRenaming } from '../model/ui.ts';
import { askToDelete } from '../screens/Ending.tsx';
import { useSource, useWorld } from '../world.tsx';

/** What can be done to an agent as a whole, behind the three dots in its head. */
export function AgentMenu({ agent, alone }: { agent: Agent; alone?: boolean }) {
  const source = useSource();
  const keptDays = useWorld((world) => world.engine.keptDays);
  /** Archive is asked twice: picked from the menu, it asks here, in the menu's place, before anything is done. */
  const [ending, setEnding] = useState<'asking' | 'ending' | null>(null);
  /** Restart is asked twice only in the middle of a turn, which it stops. */
  const [restarting, setRestarting] = useState(false);
  const again = () => {
    const restart = (agent.again?.words ?? 'Restart').startsWith('Restart');
    setRestarting(false);
    source.runAgain(agent.id).then(
      () => toast(`${agent.name} is ${restart ? 'restarting' : 'starting'}.`),
      (problem: unknown) =>
        toast(
          problem instanceof Error
            ? problem.message
            : `${agent.name} couldn’t be ${restart ? 'restarted' : 'started'}.`,
        ),
    );
  };
  const end = () => {
    setEnding('ending');
    source.end(agent.id).then(
      (said) => {
        toast(said ?? `${agent.name} is archived.`, said ? 6000 : 2600);
        go({ screen: 'needs-you' });
      },
      (problem: unknown) => {
        setEnding(null);
        toast(problem instanceof Error ? problem.message : `${agent.name} couldn’t be archived.`);
      },
    );
  };
  if (restarting) {
    return (
      <span className="row-gap" role="group" aria-label={`Restart ${agent.name}`}>
        <span className="clip">{`Restart ${agent.name}? It’s in the middle of a turn, and restarting stops it.`}</span>
        <Button kind="quiet" small onClick={() => setRestarting(false)}>
          Keep it
        </Button>
        <Button kind="sec" small className="danger" onClick={again}>
          Restart it
        </Button>
      </span>
    );
  }
  if (ending) {
    return (
      <span className="row-gap" role="group" aria-label={`Archive ${agent.name}`}>
        <span className="clip">
          {ending === 'ending'
            ? 'Archiving…'
            : `Archive ${agent.name}? It stops, and can be started again from Archived${keptDays ? ` for ${keptDays} days` : ''}.`}
        </span>
        {ending === 'asking' ? (
          <>
            <Button kind="quiet" small onClick={() => setEnding(null)}>
              Keep it
            </Button>
            <Button kind="sec" small onClick={end}>
              Archive it
            </Button>
          </>
        ) : null}
      </span>
    );
  }
  const run = (what: string) => {
    if (what === 'end') setEnding('asking');
    if (what === 'delete') askToDelete(agent);
    if (what === 'again' && agent.again) {
      if (agent.again.blocked) toast(agent.again.blocked);
      else if (agent.again.midTurn) setRestarting(true);
      else again();
    }
    if (what === 'finder') source.showFolder?.(agent.id);
    if (what === 'open') go({ screen: 'agent', agent: agent.id });
    if (what === 'rename') setRenaming(agent.id);
  };
  return (
    <Picker
      look="icon"
      label={`More for ${agent.name}`}
      value={null}
      onPick={run}
      options={[
        ...(alone ? [] : [{ id: 'open', name: 'Open alone', icon: 'expand' }]),
        { id: 'rename', name: 'Rename', icon: 'edit' },
        ...(agent.again
          ? [
              {
                id: 'again',
                name: agent.again.words,
                ...(agent.again.blocked ? { note: agent.again.blocked } : {}),
                icon: 'reload',
              },
            ]
          : []),
        ...(source.showFolder && agent.machine === 'this'
          ? [{ id: 'finder', name: 'Show its folder in Finder', icon: 'folder' }]
          : []),
        {
          id: 'end',
          name: 'Archive',
          note: keptDays ? `Kept for ${keptDays} days, then removed` : 'Its folder and conversation stay',
          icon: 'archive',
        },
        { id: 'delete', name: 'Delete…', note: 'For good, with its conversation', icon: 'x', danger: true },
      ]}
    />
  );
}
