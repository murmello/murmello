import { useState } from 'react';
import { Button } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { webPage } from '../lib/web.ts';
import type { Agent } from '../model/types.ts';
import { go, openNewAgent, setRenaming } from '../model/ui.ts';
import { askToDelete } from '../screens/Ending.tsx';
import { useSource, useWorld } from '../world.tsx';

export function AgentMenu({ agent, alone }: { agent: Agent; alone?: boolean }) {
  const source = useSource();
  const keptDays = useWorld((world) => world.engine.keptDays);
  const inGit = useWorld((world) => !!agent.mounts || world.workspaces[agent.id]?.repository !== null);
  const [ending, setEnding] = useState<'asking' | 'ending' | null>(null);
  const end = () => {
    setEnding('ending');
    source.end(agent.id).then(
      (said) => {
        toast(said ?? `${agent.name} is ${own ? 'stopped' : 'archived'}.`, said ? 6000 : 2600);
        go({ screen: 'needs-you' });
      },
      (problem: unknown) => {
        setEnding(null);
        toast(problem instanceof Error ? problem.message : `${agent.name} couldn’t be archived.`);
      },
    );
  };
  const own = agent.guest && agent.mine && agent.branchedFrom;
  if (agent.guest && !own && !agent.branching) return <span className="chip">Shared with you</span>;
  if (ending) {
    return (
      <span className="row-gap" role="group" aria-label={`Archive ${agent.name}`}>
        <span className="clip">
          {ending === 'ending'
            ? own
              ? 'Stopping…'
              : 'Archiving…'
            : own
              ? `Stop ${agent.name}? Its folder stays on their computer.`
              : `Archive ${agent.name}? It stops, and can be started again from Archived${keptDays ? ` for ${keptDays} days` : ''}.`}
        </span>
        {ending === 'asking' ? (
          <>
            <Button kind="quiet" small onClick={() => setEnding(null)}>
              Keep it
            </Button>
            <Button kind="sec" small onClick={end}>
              {own ? 'Stop it' : 'Archive it'}
            </Button>
          </>
        ) : null}
      </span>
    );
  }
  const branch = () =>
    source.branchShared(agent.id).then(
      (made) => go({ screen: 'agent', agent: made }),
      (problem: unknown) => toast(problem instanceof Error ? problem.message : 'It couldn’t be branched.', 6000),
    );
  if (agent.guest) {
    return (
      <>
        <span
          className="chip"
          {...(own
            ? { 'data-tip': 'This runs on its owner’s computer with their sign-in. They can see it and stop it.' }
            : {})}
        >
          {own ? 'Yours, on their computer' : 'Shared with you'}
        </span>
        <Picker
          look="icon"
          label={`More for ${agent.name}`}
          value={null}
          onPick={(what) => {
            if (what === 'branch') void branch();
            if (what === 'rename') setRenaming(agent.id);
            if (what === 'end') setEnding('asking');
          }}
          options={
            own
              ? [
                  { id: 'rename', name: 'Rename', icon: 'edit' },
                  { id: 'end', name: 'Stop', note: 'Its folder stays on their computer', icon: 'archive' },
                ]
              : [
                  {
                    id: 'branch',
                    name: 'Branch new agent',
                    note: 'Runs on its owner’s computer with their sign-in. They can see it and stop it',
                    icon: 'branch',
                  },
                ]
          }
        />
      </>
    );
  }
  const run = (what: string) => {
    if (what === 'end') setEnding('asking');
    if (what === 'delete') askToDelete(agent);
    if (what === 'finder') source.showFolder?.(agent.id);
    if (what === 'branch') openNewAgent(agent.id);
    if (what === 'open') go({ screen: 'agent', agent: agent.id });
    if (what === 'rename') setRenaming(agent.id);
    if (what === 'share') webPage()?.share?.(agent);
  };
  return (
    <Picker
      look="icon"
      label={`More for ${agent.name}`}
      value={null}
      onPick={run}
      options={[
        ...(alone ? [] : [{ id: 'open', name: 'Open alone', icon: 'expand' }]),
        ...(inGit
          ? [{ id: 'branch', name: 'Branch new agent', note: 'Starts from its work as it is now', icon: 'branch' }]
          : []),
        ...(webPage()?.share
          ? [
              {
                id: 'share',
                name: 'Share…',
                note: webPage()?.Team ? 'With your team, or by a link' : 'A link to watch it',
                icon: 'eye',
              },
            ]
          : []),
        { id: 'rename', name: 'Rename', icon: 'edit' },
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
