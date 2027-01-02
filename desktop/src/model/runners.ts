import type { ComponentType } from 'react';
import { type RepositoryNamed, type RepositorySet, repositoryName } from './repositories.ts';
import { createStore } from './store.ts';

export interface RunnerView {
  id: string;
  name: string;
  online: boolean;
}

export interface Author {
  name: string;
  email: string;
}

export const signable = ({ name, email }: Author): boolean =>
  /^[^\p{Cc}<>]{1,200}$/u.test(name.trim()) && /^[^\s@<>]+@[^\s@<>]+$/.test(email.trim());

export interface Runners {
  list(): Promise<RunnerView[]>;
  ask(runner: string, method: string, path: string, body?: unknown): Promise<unknown>;
  start(runner: string, environment: string, name: string, author: Author | null): Promise<void>;
  author: { get(): Author; keep(author: Author): void };
  AddRunner: ComponentType<{ done: () => void }>;
}

export interface EnvironmentRepository {
  name: string;
  origin: string;
  branch: string | null;
  access: 'ro' | 'rw';
}

export type EnvironmentImage =
  | { kind: 'setup'; commands: string[] }
  | { kind: 'dockerfile'; dockerfile: string }
  | { kind: 'image'; reference: string };

export interface EnvironmentDefinition {
  name: string;
  image: EnvironmentImage;
  repositories: EnvironmentRepository[];
  dotfiles: { origin: string; branch: string | null; install: string } | null;
  secrets: string[];
  memory: 1 | 2 | 4 | 8;
  idleMinutes: number;
  hours: number | null;
}

export interface EnvironmentView {
  definition: EnvironmentDefinition;
  build: {
    id: string;
    state: 'building' | 'ready' | 'failed';
    started: number;
    ended: number | null;
    why: string | null;
  } | null;
  image: { built: number; current: boolean } | null;
  missing: string[];
}

export type HostedMachineState = 'starting' | 'running' | 'suspending' | 'asleep' | 'resuming' | 'ended';

export interface HostedMachine {
  key: string;
  environment: string;
  state: HostedMachineState;
  made: number;
  ends: number | null;
  name?: string;
  why?: string | null;
  waiting?: unknown[];
  endsSoon?: boolean;
  access?: 'view' | 'control' | 'full';
}

export interface RunnerAbout {
  kind: 'docker' | 'microvm';
  longestHours: number | null;
  limits: { machines: number; hoursPerDay: number };
}

export interface RunnerWorld {
  about: RunnerAbout;
  environments: EnvironmentView[];
  secrets: string[];
  machines: HostedMachine[];
  others: HostedMachine[];
}

export const runnersStore = createStore<{ runners: Runners | null }>({ runners: null });
export const setRunners = (runners: Runners): void => runnersStore.set({ runners });

export const blankEnvironment = (longestHours: number | null): EnvironmentDefinition => ({
  name: '',
  image: { kind: 'setup', commands: [] },
  repositories: [],
  dotfiles: null,
  secrets: [],
  memory: 2,
  idleMinutes: 10,
  hours: longestHours,
});

export const MOST_REPOSITORIES = 20;

const nameOf = (origin: string): string =>
  repositoryName(origin)
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 90) || 'repository';

export function cloneAddress(said: string): string | null {
  const text = said.trim();
  const scp = /^(?:[\w-]+@)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+):(?!\/\/|\d+\/)\/?(.+)$/.exec(text);
  const ssh = /^ssh:\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+)$/.exec(text);
  const [, host, path] = scp ?? ssh ?? [];
  const whole = host
    ? `https://${host}/${path}`
    : /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\/./.test(text)
      ? `https://${text}`
      : text;
  if (!/^https?:\/\/[^\s@?#]+$/.test(whole) || !URL.canParse(whole)) return null;
  const { hostname, protocol, pathname } = new URL(whole);
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
  if (protocol !== 'https:' && !local) return null;
  return pathname.split('/').filter(Boolean).length ? whole.replace(/\/+$/, '') : null;
}

const same = (one: string, other: string): boolean => {
  const key = (origin: string) =>
    origin
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
      .toLowerCase();
  return key(one) === key(other);
};

export function withRepositories(
  now: EnvironmentRepository[],
  more: { origin: string; access: EnvironmentRepository['access'] }[],
): { repositories: EnvironmentRepository[]; over: number } {
  const repositories = [...now];
  let over = 0;
  for (const { origin, access } of more) {
    const at = repositories.findIndex((one) => same(one.origin, origin));
    const there = repositories[at];
    if (there) repositories[at] = { ...there, access };
    else if (repositories.length >= MOST_REPOSITORIES) over += 1;
    else {
      const taken = new Set(repositories.map((one) => one.name.toLowerCase()));
      const plain = nameOf(origin);
      let name = plain;
      for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${plain}-${n}`;
      repositories.push({ name, origin, branch: null, access });
    }
  }
  return { repositories, over };
}

export function fromSet(given: RepositoryNamed[]): {
  found: { origin: string; access: EnvironmentRepository['access'] }[];
  without: string[];
} {
  const found = [];
  const without = [];
  for (const { origin, folder, access } of given) {
    const address = origin ? cloneAddress(origin) : null;
    if (address) found.push({ origin: address, access });
    else without.push(repositoryName(origin ?? folder ?? ''));
  }
  return { found, without };
}

export interface FoundSet extends RepositorySet {
  machine: string;
}

export function distinctSets(found: FoundSet[]): FoundSet[] {
  const seen = new Set<string>();
  return found.filter(({ name, shared, repositories }) => {
    const held = repositories.map(({ folder, origin, access }) => [origin ?? folder, access]);
    const key = JSON.stringify([name, shared, held]);
    return !seen.has(key) && seen.add(key);
  });
}

export async function readRunner(runners: Runners, runner: string): Promise<RunnerWorld> {
  const read = (path: string) => runners.ask(runner, 'GET', path);
  const [about, environments, secrets, machines] = await Promise.all([
    read('runner'),
    read('environments'),
    read('secrets'),
    read('machines'),
  ]);
  return {
    about: about as RunnerAbout,
    environments: (environments as { environments: EnvironmentView[] }).environments,
    secrets: (secrets as { secrets: string[] }).secrets,
    ...(machines as { machines: HostedMachine[]; others: HostedMachine[] }),
  };
}

const said: Record<string, string> = {
  forbidden: 'You may not do that on this runner.',
  invalid_definition: 'The runner doesn’t take that.',
  invalid_secret: 'That name can’t be used. Use letters, digits and _, and not a name the machine sets itself.',
  secret_in_definition:
    'A secret’s value is written in the environment itself. Take it out, and name the secret below.',
  secret_missing: 'Some of its secrets have no value yet.',
  secrets_too_large: 'Its secrets are too long together for this runner.',
  environment_in_use: 'Machines still run in it. Remove them first.',
  environment_not_built: 'Build it first.',
  already_building: 'It is being built already.',
  machine_not_running: 'It isn’t awake.',
  token_elsewhere: 'That runner belongs to another workspace.',
  machine_busy: 'It is working on something, so it stays awake.',
  machine_gone: 'That machine is gone.',
  machine_not_found: 'That machine isn’t there anymore.',
  machine_not_resumed: 'It didn’t wake up. Try again in a moment.',
  machine_not_started: 'The machine didn’t start. Try again in a moment.',
  too_many_machines: 'As many machines are awake as this runner allows. Put one to sleep, or remove one.',
  hours_used_up: 'This runner’s hours for today are used up.',
  machine_offline: 'The runner isn’t connected.',
};

export function runnerWords(error: unknown): string {
  const { code, why } = (error ?? {}) as { code?: string; why?: string };
  const words = (code && said[code]) || 'Something went wrong. Try again in a moment.';
  return why && code === 'invalid_definition' ? `${words} ${why}` : words;
}
