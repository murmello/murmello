import { type MouseEvent, useState } from 'react';
import { Button } from '../kit.tsx';
import { openContextMenu } from '../lib/ContextMenu.tsx';
import { toast } from '../lib/toast.tsx';
import { archiveWords, deleteNowWords, deleteWords } from '../model/archived.ts';
import type { Source } from '../model/source.ts';
import { createStore, useStore } from '../model/store.ts';
import type { Agent, EndedAgent } from '../model/types.ts';
import { go, setRenaming, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { Ask } from './Ask.tsx';

// Archiving and deleting, asked first wherever they are offered: an agent's menus, and the archived agents. An agent
// archived is one its engine ended: it stops, and stays where it can be started again until its engine removes it.
// One deleted while it runs is ended and then deleted, and never stands in Archived.

type Asking =
  | { kind: 'end'; agents: string[] }
  | { kind: 'delete'; agent: Agent }
  | { kind: 'delete-ended'; agents: string[] };

const asking = createStore<Asking | null>(null);
/** Asks first whether to archive one agent, or several picked together. */
export const askToEnd = (agents: string | string[]) =>
  asking.set({ kind: 'end', agents: typeof agents === 'string' ? [agents] : agents });
/** Asks first whether to delete an agent that runs for good, without archiving it. The agent is kept as it was asked
 *  about: ending it takes it from the agents the question would otherwise look it up in. */
export const askToDelete = (agent: Agent) => asking.set({ kind: 'delete', agent });
/** Asks first whether to delete these archived agents for good. */
export const askToDeleteEnded = (agents: string[]) => asking.set({ kind: 'delete-ended', agents });
const close = () => asking.set(null);

const failed = (problem: unknown, otherwise: string) => (problem instanceof Error ? problem.message : otherwise);
/** An agent's page that is gone gives way to Needs you. */
const leave = (agents: string[]) => {
  const route = ui.get().route;
  if (route.screen === 'agent' && agents.includes(route.agent)) go({ screen: 'needs-you' });
};

/** What archiving agents stops, said where one of them is busy: a turn under way, or a question nobody answered. */
export function stopsWords(agents: Agent[]): string | null {
  const busy = agents.filter((agent) => agent.status !== 'idle');
  if (!busy.length) return null;
  if (busy.length === 1)
    return busy[0]!.status === 'working'
      ? `${busy[0]!.name} is working: its turn stops.`
      : `${busy[0]!.name} is waiting for you: what it asks goes unanswered.`;
  return `${busy.length} of them are working or waiting for you: they stop.`;
}

/** Archives agents one after another, each as its own Archive does. The names of those that couldn't be. */
export async function endEach(end: Source['end'], agents: Agent[]): Promise<string[]> {
  const missed: string[] = [];
  for (const agent of agents) await end(agent.id).catch(() => missed.push(agent.name));
  return missed;
}

/** The menu an agent's row or tile offers at the mouse's other button: open it, rename it where its name stands in its
 *  conversation's head, archive it, or delete it. */
export function agentMenu(event: MouseEvent, agent: Agent) {
  openContextMenu(
    event,
    agent.name,
    [
      { id: 'open', name: 'Open', icon: 'arrow' },
      { id: 'rename', name: 'Rename…', icon: 'edit' },
      { id: 'end', name: 'Archive…', icon: 'archive' },
      'line',
      { id: 'delete', name: 'Delete…', icon: 'x', danger: true },
    ],
    (id) => {
      if (id === 'open' || id === 'rename') go({ screen: 'agent', agent: agent.id });
      if (id === 'rename') setRenaming(agent.id);
      if (id === 'end') askToEnd(agent.id);
      if (id === 'delete') askToDelete(agent);
    },
  );
}

/** Starts an archived agent again and shows it. */
export function startAgain(source: Source, agent: EndedAgent): Promise<void> {
  return source.runAgain(agent.id).then(
    () => go({ screen: 'agent', agent: agent.id }),
    (problem: unknown) => toast(failed(problem, `${agent.name} couldn’t be started.`), 6000),
  );
}

/** The menu an archived agent's row offers at the mouse's other button: open it, start it again, or delete it. */
export function archivedMenu(event: MouseEvent, agent: EndedAgent, source: Source) {
  openContextMenu(
    event,
    agent.name,
    [
      { id: 'open', name: 'Open', icon: 'arrow' },
      { id: 'start', name: 'Start again', icon: 'reload' },
      'line',
      { id: 'delete', name: 'Delete for good…', icon: 'x', danger: true },
    ],
    (id) => {
      if (id === 'open') go({ screen: 'agent', agent: agent.id });
      if (id === 'start') void startAgain(source, agent);
      if (id === 'delete') askToDeleteEnded([agent.id]);
    },
  );
}

function EndAgents({ agents: asked }: { agents: Agent[] }) {
  const source = useSource();
  const keptDays = useWorld((world) => world.engine.keptDays);
  // Those asked about, as they were: one archived while the others still are keeps the question as it was put.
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
          toast(said ?? `${one.name} is archived.`, said ? 6000 : 2600);
          leave([one.id]);
        },
        (problem) => {
          setBusy(false);
          toast(failed(problem, `${one.name} couldn’t be archived.`), 6000);
        },
      );
      return;
    }
    const missed = await endEach(source.end, agents);
    close();
    toast(
      missed.length
        ? `${missed.join(', ')} couldn’t be archived. The rest are.`
        : `${agents.length} agents are archived.`,
      missed.length ? 6000 : 2600,
    );
    leave(agents.filter((agent) => !missed.includes(agent.name)).map((agent) => agent.id));
  };
  const stops = stopsWords(agents);
  return (
    <Ask
      title={one ? `Archive ${one.name}?` : `Archive ${agents.length} agents?`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            {one ? 'Keep it' : 'Keep them'}
          </Button>
          <Button kind="sec" className={busy ? 'off' : undefined} aria-disabled={busy} onClick={() => void end()}>
            {busy ? 'Archiving…' : one ? 'Archive it' : `Archive ${agents.length}`}
          </Button>
        </>
      }
    >
      <p className="lede">{archiveWords(agents.length, keptDays)}</p>
      {stops ? <p className="lede">{stops}</p> : null}
    </Ask>
  );
}

function DeleteAgent({ agent }: { agent: Agent }) {
  const source = useSource();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await source.end(agent.id);
    } catch (problem) {
      setBusy(false);
      toast(failed(problem, `${agent.name} couldn’t be stopped, so it wasn’t deleted.`), 6000);
      return;
    }
    const deleted = await source.deleteForGood(agent.id).then(
      () => true,
      () => false,
    );
    close();
    leave([agent.id]);
    toast(
      deleted ? `${agent.name} was deleted.` : `${agent.name} is archived, but couldn’t be deleted. Delete it there.`,
      deleted ? 2600 : 6000,
    );
  };
  const stops = stopsWords([agent]);
  return (
    <Ask
      title={`Delete ${agent.name} for good?`}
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
            {busy ? 'Deleting…' : 'Delete it'}
          </Button>
        </>
      }
    >
      <p className="lede">{deleteNowWords(agent)}</p>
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
    leave(ended.filter((agent) => !missed.includes(agent.name)).map((agent) => agent.id));
    toast(
      missed.length
        ? `${missed.join(', ')} couldn’t be deleted. The rest are gone.`
        : `${ended.length === 1 ? `${ended[0]?.name ?? 'The agent'} was` : `${ended.length} archived agents were`} deleted.`,
      missed.length ? 6000 : 2600,
    );
  };
  const count = ended.length === 1 ? (ended[0]?.name ?? 'this agent') : `${ended.length} archived agents`;
  const words = deleteWords(ended);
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
      <p className="lede">{words.lede}</p>
      {words.warn ? <p className="lede warn">{words.warn}</p> : null}
    </Ask>
  );
}

/** The question asked, over the window. One whose agent has gone meanwhile is dropped; deleting an agent that runs
 *  keeps its question while the agent ends under it. */
export function EndingAsks() {
  const asked = useStore(asking, (state) => state);
  const all = useWorld((world) => world.agents);
  const ending = asked?.kind === 'end' ? all.filter((each) => asked.agents.includes(each.id)) : [];
  const endedNow = useWorld((world) => world.ended);
  const deleting = asked?.kind === 'delete-ended' ? endedNow.filter((each) => asked.agents.includes(each.id)) : [];
  if (asked?.kind === 'end' && ending.length) return <EndAgents agents={ending} key={asked.agents.join(' ')} />;
  if (asked?.kind === 'delete') return <DeleteAgent agent={asked.agent} key={asked.agent.id} />;
  if (asked?.kind === 'delete-ended' && deleting.length)
    return <DeleteEnded agents={deleting} key={asked.agents.join(' ')} />;
  return null;
}
