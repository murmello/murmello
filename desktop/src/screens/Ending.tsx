import { type MouseEvent, useState } from 'react';
import { Button } from '../kit.tsx';
import { openContextMenu } from '../lib/ContextMenu.tsx';
import { toast } from '../lib/toast.tsx';
import type { Source } from '../model/source.ts';
import { createStore, useStore } from '../model/store.ts';
import type { Agent, EndedAgent } from '../model/types.ts';
import { go, setRenaming, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { Ask } from './Ask.tsx';

// Ending and deleting, asked first wherever they are offered: an agent's menus, and the ended agents.

type Asking = { kind: 'end'; agents: string[] } | { kind: 'delete-ended'; agents: string[] };

const asking = createStore<Asking | null>(null);
/** Asks first whether to end one agent, or several picked together. */
export const askToEnd = (agents: string | string[]) =>
  asking.set({ kind: 'end', agents: typeof agents === 'string' ? [agents] : agents });
/** Asks first whether to delete these ended agents for good. */
export const askToDeleteEnded = (agents: string[]) => asking.set({ kind: 'delete-ended', agents });
const close = () => asking.set(null);

const failed = (problem: unknown, otherwise: string) => (problem instanceof Error ? problem.message : otherwise);
/** An agent's page that is gone gives way to Needs you. */
const leave = (agents: string[]) => {
  const route = ui.get().route;
  if (route.screen === 'agent' && agents.includes(route.agent)) go({ screen: 'needs-you' });
};

/** What ending agents stops, said where one of them is busy: a turn under way, or a question nobody answered. */
export function stopsWords(agents: Agent[]): string | null {
  const busy = agents.filter((agent) => agent.status !== 'idle');
  if (!busy.length) return null;
  if (busy.length === 1)
    return busy[0]!.status === 'working'
      ? `${busy[0]!.name} is working: its turn stops.`
      : `${busy[0]!.name} is waiting for you: what it asks goes unanswered.`;
  return `${busy.length} of them are working or waiting for you: they stop.`;
}

/** Ends agents one after another, each as its own End does. The names of those that couldn't be ended. */
export async function endEach(end: Source['end'], agents: Agent[]): Promise<string[]> {
  const missed: string[] = [];
  for (const agent of agents) await end(agent.id).catch(() => missed.push(agent.name));
  return missed;
}

/** The menu an agent's row or tile offers at the mouse's other button: open it, rename it where its name stands in its
 *  conversation's head, or end it. */
export function agentMenu(event: MouseEvent, agent: Agent) {
  openContextMenu(
    event,
    agent.name,
    [
      { id: 'open', name: 'Open', icon: 'arrow' },
      { id: 'rename', name: 'Rename…', icon: 'edit' },
      { id: 'end', name: 'End this agent…', icon: 'stop', danger: true },
    ],
    (id) => {
      if (id === 'open' || id === 'rename') go({ screen: 'agent', agent: agent.id });
      if (id === 'rename') setRenaming(agent.id);
      if (id === 'end') askToEnd(agent.id);
    },
  );
}

function EndAgents({ agents: asked }: { agents: Agent[] }) {
  const source = useSource();
  // Those asked about, as they were: one that ends while the others still are keeps the question as it was put.
  const [agents] = useState(asked);
  const [busy, setBusy] = useState(false);
  const one = agents.length === 1 ? agents[0]! : null;
  const end = async () => {
    if (busy) return;
    setBusy(true);
    if (one) {
      source.end(one.id).then(
        (said) => {
          close();
          toast(said ?? `${one.name} has ended.`, said ? 6000 : 2600);
          leave([one.id]);
        },
        (problem) => {
          setBusy(false);
          toast(failed(problem, `${one.name} couldn’t be ended.`), 6000);
        },
      );
      return;
    }
    const missed = await endEach(source.end, agents);
    close();
    toast(
      missed.length ? `${missed.join(', ')} couldn’t be ended. The rest have.` : `${agents.length} agents have ended.`,
      missed.length ? 6000 : 2600,
    );
    leave(agents.filter((agent) => !missed.includes(agent.name)).map((agent) => agent.id));
  };
  const stops = stopsWords(agents);
  return (
    <Ask
      title={one ? `End ${one.name}?` : `End ${agents.length} agents?`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            {one ? 'Keep it' : 'Keep them'}
          </Button>
          <Button kind="sec" className={busy ? 'danger off' : 'danger'} aria-disabled={busy} onClick={() => void end()}>
            {busy ? 'Ending…' : one ? 'End it' : `End ${agents.length}`}
          </Button>
        </>
      }
    >
      <p className="lede">
        {one
          ? 'Its processes and shells stop and it leaves the list. Its folder and conversation stay where they are.'
          : 'Their processes and shells stop and they leave the list. Their folders and conversations stay where they are.'}
      </p>
      {stops ? <p className="lede">{stops}</p> : null}
    </Ask>
  );
}

function DeleteEnded({ agents }: { agents: EndedAgent[] }) {
  const source = useSource();
  // Those asked about, as they were: each one deleted leaves the list while the rest still go.
  const [ended] = useState(agents);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const missed: string[] = [];
    for (const agent of ended) await source.deleteForGood(agent.id).catch(() => missed.push(agent.name));
    close();
    toast(
      missed.length
        ? `${missed.join(', ')} couldn’t be deleted. The rest are gone.`
        : `${ended.length === 1 ? 'The ended agent was' : `${ended.length} ended agents were`} deleted.`,
      missed.length ? 6000 : 2600,
    );
  };
  const count = ended.length === 1 ? (ended[0]?.name ?? 'the ended agent') : `${ended.length} ended agents`;
  return (
    <Ask
      title={`Delete ${count} for good?`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            Cancel
          </Button>
          <Button
            kind="sec"
            className={busy ? 'danger off' : 'danger'}
            aria-disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? 'Deleting…' : ended.length === 1 ? 'Delete it' : `Delete ${ended.length}`}
          </Button>
        </>
      }
    >
      <p className="lede">Its conversation goes too, and it can’t be started again. Its folder stays as it is.</p>
    </Ask>
  );
}

/** The question asked, over the window. One whose agent has gone meanwhile is dropped. */
export function EndingAsks() {
  const asked = useStore(asking, (state) => state);
  const all = useWorld((world) => world.agents);
  const ending = asked?.kind === 'end' ? all.filter((each) => asked.agents.includes(each.id)) : [];
  const endedNow = useWorld((world) => world.ended);
  const deleting = asked?.kind === 'delete-ended' ? endedNow.filter((each) => asked.agents.includes(each.id)) : [];
  if (asked?.kind === 'end' && ending.length) return <EndAgents agents={ending} key={asked.agents.join(' ')} />;
  if (asked?.kind === 'delete-ended' && deleting.length)
    return <DeleteEnded agents={deleting} key={asked.agents.join(' ')} />;
  return null;
}
