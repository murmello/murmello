import { hostOf, type Limits } from './cloud.ts';
import { keepReading, keptReading } from './kept.ts';
import type { EgressAnswer } from './types.ts';

export interface AskedDomain {
  host: string;
  port: number;
  allowed: boolean;
  times: number;
  last: number | null;
}

export interface RepositoryAsks {
  file: string;
  mark: string;
  allow: string[];
  afterWorktree: string | null;
  approved: boolean;
}

export interface Egress {
  on: boolean;
  allow: string[];
  own: string[];
  secrets: string[];
  asked: AskedDomain[];
}

export interface Confinement {
  on: boolean;
  profile: 'standard' | 'read-only' | null;
  problem: string | null;
  asks: RepositoryAsks | null;
}

export interface SandboxReading {
  egress: Egress;
  confinement: Confinement;
}

export type SandboxLevel = 'off' | 'standard' | 'read-only';

export interface FolderSandbox {
  file: boolean;
  profile: 'standard' | 'read-only' | null;
  problem: string | null;
  asks: RepositoryAsks | null;
}

export interface SandboxSource {
  folder(path: string, machine: string): Promise<FolderSandbox>;
  unavailable(machine: string): Promise<string | null>;
  limits(machine: string): Promise<Limits | null>;
  read(agent: string): Promise<SandboxReading>;
  answer(agent: string, id: string, answer: EgressAnswer): void;
  disallow(agent: string, domain: string): Promise<void>;
  approve(agent: string, mark: string): Promise<void>;
  putOff(agent: string, mark: string): void;
  link(agent: string, reads: string[]): Promise<void>;
}

export const sandboxLevels: { id: SandboxLevel; name: string; note: string }[] = [
  { id: 'off', name: 'Not sandboxed', note: 'It can use whatever your account on this machine can' },
  {
    id: 'standard',
    name: 'Sandboxed',
    note: 'It writes only in its folder, doesn’t see the rest of your home, and asks before it reaches a new domain',
  },
  { id: 'read-only', name: 'Sandboxed, read-only', note: 'The same, and it can’t change its folder' },
];

export const isSandboxLevel = (value: string): value is SandboxLevel => sandboxLevels.some(({ id }) => id === value);

const STRICTNESS: Record<SandboxLevel, number> = { off: 0, standard: 1, 'read-only': 2 };
const stricter = (one: SandboxLevel, other: SandboxLevel) => (STRICTNESS[one] < STRICTNESS[other] ? other : one);

export const leastOf = (limits: Limits | null): SandboxLevel => limits?.ceiling?.sandbox ?? 'off';

export const levelsOffered = (sets: FolderSandbox | null, needed: boolean, least: SandboxLevel, whose: string) =>
  sandboxLevels
    .filter(({ id }) => (id !== 'off' || !needed) && (id !== 'standard' || sets?.profile !== 'read-only'))
    .map((each) =>
      STRICTNESS[each.id] < STRICTNESS[least]
        ? { ...each, disabled: true, note: `Not allowed here. ${requiredWords(least, whose)}` }
        : each,
    );

export const levelFor = (
  sets: FolderSandbox | null,
  chosen: SandboxLevel | null,
  needed: boolean,
  least: SandboxLevel,
): SandboxLevel => {
  const said = chosen ?? sets?.profile ?? 'off';
  const level = stricter(said === 'off' && needed ? 'standard' : said, least);
  return level === 'standard' && sets?.profile === 'read-only' ? 'read-only' : level;
};

const startedKept = (machine: string): string => `start-sandbox:${machine}`;

export const keepStarted = (machine: string, level: SandboxLevel): void =>
  keepReading(startedKept(machine), level, true);

export function startedWith(machine: string, sets: FolderSandbox | null): SandboxLevel | null {
  const last = keptReading<unknown>(startedKept(machine), true);
  return typeof last === 'string' && isSandboxLevel(last) ? stricter(last, sets?.profile ?? 'off') : null;
}

const requiredWords = (least: SandboxLevel, whose: string): string =>
  `${whose} requires a ${least === 'read-only' ? 'read-only ' : ''}sandbox.`;

export function limitWhose({ organization, left }: Limits, team: string | null): string {
  if (!organization) return 'This machine’s own limits file';
  return (left ? null : team) ?? hostOf(organization);
}

export const conversationsRefused = (limits: Limits | null, whose: string): string | null =>
  leastOf(limits) === 'read-only'
    ? `${requiredWords('read-only', whose)} Only programs in a terminal can have one, so chats don’t start here.`
    : null;

const MOST_NAMED = 5;
const sitesWords = (hosts: string[]): string => {
  const more = hosts.length - MOST_NAMED;
  const named = hosts.slice(0, MOST_NAMED).join(', ');
  return hosts.length ? `${named}${more > 0 ? ` and ${more} more` : ''}, and ` : '';
};

export function limitWords(limits: Limits, whose: string, level: SandboxLevel): string[] {
  const { ceiling, left, problem } = limits;
  const said: string[] = [];
  const who = () => (said.length > (problem ? 1 : 0) ? 'It also' : whose);
  if (problem) said.push(`The strictest limits hold on this machine for now: ${problem.replace(/\.$/, '')}.`);
  if (ceiling && ceiling.sandbox !== 'off')
    said.push(conversationsRefused(limits, whose) ?? requiredWords(ceiling.sandbox, whose));
  if (ceiling?.hosts) {
    said.push(
      `${who()} allows reaching only ${sitesWords(ceiling.hosts)}what its own service needs.${
        level === 'off'
          ? ' Without a sandbox, a program that ignores the proxy still reaches the rest.'
          : ceiling.hosts.length
            ? ' You’re still asked first.'
            : ''
      }`,
    );
  }
  if (ceiling && !ceiling.setup) said.push(`${who()} doesn’t let a repository run commands of its own.`);
  if (left && said.length) {
    said.push(`This machine has left ${whose}. Its limits hold until somebody lifts them there.`);
  }
  return said;
}

export const domainsAbout = (allowed: string[], limits: Limits | null, whose: string): string | null => {
  const hosts = limits?.ceiling?.hosts;
  const most = !hosts
    ? null
    : hosts.length
      ? `${whose} lets you allow only ${hosts.join(', ')}.`
      : `${whose} lets you allow none.`;
  const none = allowed.length ? null : hosts?.length === 0 ? 'None.' : 'None yet. It asks you first.';
  return [none, most].filter(Boolean).join(' ') || null;
};

export const waitsWords = (asks: RepositoryAsks, here: boolean, barred: string | null): string => {
  if (barred && asks.afterWorktree)
    return `It starts without this: ${barred} doesn’t allow a repository’s own commands.`;
  if (asks.approved) return 'You approved this for this repository.';
  return here
    ? 'It starts without this, and you’re asked to approve it.'
    : 'It starts without this, until you approve it on that machine.';
};

export const domainWords = ({ host, port }: { host: string; port: number }): string =>
  port === 443 || port === 80 ? host : `${host.includes(':') ? `[${host}]` : host}:${port}`;

export const egressAnswers: { key: EgressAnswer; words: string; about: string }[] = [
  { key: 'hour', words: 'Allow for an hour', about: 'It goes on now, and asks again after that.' },
  {
    key: 'always',
    words: 'Always allow for this agent',
    about: 'It goes on now, and from now on without asking.',
  },
  { key: 'no', words: 'Don’t allow', about: 'The request fails, and isn’t asked about again for an hour.' },
];

export const HELD_WORDS = 'The request is held until you answer, for an hour at most.';

export function standingWords(
  confinement: Pick<Confinement, 'on' | 'profile'>,
  inTerminal: boolean,
  held: boolean,
): { title: string; about: string } {
  if (!confinement.on)
    return {
      title: 'Not sandboxed',
      about: `It can use whatever your account on this machine can.${
        held ? ' Domains are checked only for programs that use the engine’s proxy.' : ''
      }`,
    };
  if (!inTerminal)
    return {
      title: 'Sandboxed by its coding agent',
      about: 'Its shell commands write only in its folder and reach only the hosts your own settings allow.',
    };
  return {
    title: 'Sandboxed by Murmello',
    about:
      confinement.profile === 'read-only'
        ? 'Its whole program is confined: it can’t change its folder, writes only in /tmp and a home of its own, and reaches only what’s allowed here.'
        : 'Its whole program is confined: it writes only in its folder, /tmp and a home of its own, and reaches only what’s allowed here.',
  };
}
