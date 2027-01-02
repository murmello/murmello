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

export const levelsOffered = (sets: FolderSandbox | null, needed: boolean) =>
  sandboxLevels.filter(({ id }) => (id !== 'off' || !needed) && (id !== 'standard' || sets?.profile !== 'read-only'));

export const levelFor = (sets: FolderSandbox | null, chosen: SandboxLevel | null, needed: boolean): SandboxLevel => {
  const said = chosen ?? sets?.profile ?? 'off';
  const level = said === 'off' && needed ? 'standard' : said;
  return level === 'standard' && sets?.profile === 'read-only' ? 'read-only' : level;
};

export const waitsWords = (asks: RepositoryAsks, here: boolean): string => {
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
