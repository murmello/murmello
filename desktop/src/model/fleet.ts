import { type ShownStatus, shownStatus, statusWords } from '../kit.tsx';
import { commandShown, isShell, splitCommand } from '../lib/command.ts';
import { type AgentKind, kindName } from './agent-kinds.ts';
import { repositoryName } from './repositories.ts';
import { domainWords } from './sandbox.ts';
import { createStore } from './store.ts';
import type { Agent, Machine } from './types.ts';

const SETS_A_VARIABLE = /^\w+=/;

function programIn(line: string): string {
  const word = splitCommand(line).find((each) => !SETS_A_VARIABLE.test(each)) ?? '';
  return word.split('/').at(-1) ?? word;
}

export function programOf(agent: Pick<Agent, 'command' | 'runtime'>, kinds: readonly AgentKind[]): string {
  if (!agent.command) return agent.runtime;
  if (isShell(agent.command)) return 'Shell';
  const line = commandShown(agent.command);
  const program = programIn(line);
  const kind =
    kinds.find((each) => each.command.trim() === line) ?? kinds.find((each) => programIn(each.command) === program);
  return kind ? kindName(kind) : program;
}

export const repositoriesOf = (agent: Pick<Agent, 'mounts' | 'folder'>): string[] =>
  agent.mounts?.length ? agent.mounts.map((each) => each.name) : [repositoryName(agent.folder)];

export function repositoriesWords(agent: Pick<Agent, 'mounts' | 'folder'>): string {
  const [first = '', ...more] = repositoriesOf(agent);
  return more.length ? `${first} and ${more.length} more` : first;
}

const ownerWaits = (agent: Agent): string[] => [
  ...(agent.computer?.state === 'asking' ? [`Asks to use ${agent.computer.app}`] : []),
  ...(agent.waitingEgress ?? []).map((each) => `Wants to reach ${domainWords(each)}`),
  ...(agent.waitingRepositories ?? []).map((each) => `Asks for the repository ${each.asked}`),
  ...(agent.waitingSandbox ? ['Its repository asks for more'] : []),
];

export function waitsOf(agent: Agent): string[] {
  const waits = [
    ...(agent.guest ? [] : ownerWaits(agent)),
    ...(agent.waitingTerminals ?? []).map(({ session }) =>
      session === 'agent' ? (agent.heldTask?.asks ?? 'Waits for your answer') : 'A program in its shell waits for you',
    ),
  ];
  return waits.length || agent.status !== 'needs-you' ? waits : ['Waits for your answer'];
}

export function unsentWords(why: string): string {
  if (why === 'ended') return 'Its program ended before it could take it.';
  if (why === 'declined') return 'You answered no, so it went back to its list of sessions.';
  return 'It may be in its terminal already. Look there before you send it again.';
}

export const awayWords = (machine: Machine | undefined): string | null =>
  !machine || machine.state === 'ready' ? null : machine.state === 'asleep' ? 'Asleep' : 'Not reached';

export function nowWords(agent: Agent, shown: ShownStatus): string {
  if (shown === 'needs-you') {
    const [first = '', ...more] = waitsOf(agent);
    return more.length ? `${first}, and ${more.length} more` : first;
  }
  if (agent.heldTask) return agent.heldTask.unsent ? 'Your task wasn’t sent' : 'Starting';
  if (shown === 'failed') return agent.failure || 'Its turn failed';
  if (shown === 'working') return agent.starting ? 'Starting' : agent.doing || statusWords.working;
  return statusWords[shown];
}

export type GroupBy = 'none' | 'state' | 'machine' | 'repository';
export const groupings: { id: GroupBy; name: string }[] = [
  { id: 'none', name: 'In one list' },
  { id: 'state', name: 'By state' },
  { id: 'machine', name: 'By machine' },
  { id: 'repository', name: 'By repository' },
];

export const stateOrder: readonly ShownStatus[] = ['needs-you', 'failed', 'done', 'working', 'idle'];

export interface AgentGroup {
  id: string;
  name: string;
  agents: Agent[];
}

export function groupsOf(
  agents: readonly Agent[],
  by: GroupBy,
  machines: readonly Machine[],
  unseen: readonly string[],
): AgentGroup[] {
  const group = (id: string, name: string, has: (agent: Agent) => boolean) => ({
    id: `${by}:${id}`,
    name,
    agents: agents.filter(has),
  });
  const filled = (groups: AgentGroup[]) => groups.filter((each) => each.agents.length);
  if (by === 'state')
    return filled(
      stateOrder.map((state) =>
        group(state, statusWords[state], (agent) => shownStatus(agent.status, unseen.includes(agent.id)) === state),
      ),
    );
  if (by === 'machine')
    return filled(machines.map((machine) => group(machine.id, machine.name, (agent) => agent.machine === machine.id)));
  if (by === 'repository')
    return [...new Set(agents.flatMap(repositoriesOf))]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => group(name, name, (agent) => repositoriesOf(agent).includes(name)));
  return [{ id: 'none', name: '', agents: [...agents] }];
}

interface ListView {
  by: GroupBy;
  closed: string[];
}

const KEY = 'murmello.agent-list.1';

function read(): ListView {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ListView> | null;
    return {
      by: groupings.find((each) => each.id === kept?.by)?.id ?? 'none',
      closed: Array.isArray(kept?.closed) ? kept.closed.filter((each) => typeof each === 'string') : [],
    };
  } catch {
    return { by: 'none', closed: [] };
  }
}

export const agentList = createStore<ListView>(read());

function change(next: Partial<ListView>): void {
  agentList.set((now) => ({ ...now, ...next }));
  try {
    localStorage.setItem(KEY, JSON.stringify(agentList.get()));
  } catch {}
}

export const groupAgents = (by: GroupBy) => change({ by, closed: [] });

export function toggleGroup(id: string): void {
  const { closed } = agentList.get();
  change({ closed: closed.includes(id) ? closed.filter((each) => each !== id) : [...closed, id] });
}
