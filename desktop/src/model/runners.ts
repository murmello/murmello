import type { ComponentType } from 'react';
import { createStore } from './store.ts';

export interface RunnerView {
  id: string;
  name: string;
  online: boolean;
}

export interface Runners {
  list(): Promise<RunnerView[]>;
  ask(runner: string, method: string, path: string, body?: unknown): Promise<unknown>;
  start(runner: string, environment: string, name: string): Promise<void>;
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

export const repositoryNameOf = (origin: string): string =>
  (origin.replace(/\/+$/, '').split('/').at(-1) ?? '').replace(/\.git$/, '').replace(/[^A-Za-z0-9._-]/g, '-');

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
