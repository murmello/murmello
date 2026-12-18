import { shellWord } from '../lib/command.ts';
import { createStore, useStore } from './store.ts';

export const OWN_PROFILE = 'own';
export { workspaceProfile as WORKSPACE_PROFILE } from '@murmello/contract';
export const PROFILE_RUNTIME = 'claude-code';
const PROFILE_PROGRAM = 'claude';
const PROFILE_FOLDER_SET_BY = 'CLAUDE_CONFIG_DIR';

export interface ProfileAccount {
  signedIn: boolean;
  method: string | null;
  email: string | null;
  organization: string | null;
  subscription: string | null;
}

export interface ProfileHolds {
  instructions: boolean;
  skills: string[];
  subagents: string[];
  commands: string[];
  plugins: string[];
  servers: string[];
}

export interface Profile {
  id: string;
  name: string;
  own: boolean;
  workspace: boolean;
  directory: string;
  agents: number;
  account: ProfileAccount | null;
  holds: ProfileHolds;
  signIn: { url: string | null } | null;
}

export interface ProfileSource {
  list(machine: string): Promise<Profile[]>;
  read(machine: string, id: string): Promise<Profile>;
  create(machine: string, name: string, from: string | null): Promise<Profile>;
  rename(machine: string, id: string, name: string): Promise<Profile>;
  remove(machine: string, id: string): Promise<void>;
  signIn(machine: string, id: string): Promise<string | null>;
  giveCode(machine: string, id: string, code: string): Promise<void>;
  cancelSignIn(machine: string, id: string): Promise<void>;
  signOut(machine: string, id: string): Promise<void>;
  shows(machine: string): boolean;
  show(profile: Profile): void;
  open(url: string): void;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function accountWords(profile: Profile): string {
  const account = profile.account;
  if (!account) return 'Sign-in not known';
  if (!account.signedIn) return 'Not signed in';
  const plan = account.subscription ? ` · ${capital(account.subscription)}` : '';
  if (account.email) return `Signed in as ${account.email}${plan}`;
  return account.method ? `Signed in with ${account.method}` : 'Signed in';
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

export function holdsParts(holds: ProfileHolds): string[] {
  return [
    holds.instructions ? 'Instructions' : null,
    holds.skills.length ? counted(holds.skills.length, 'skill') : null,
    holds.subagents.length ? counted(holds.subagents.length, 'subagent') : null,
    holds.commands.length ? counted(holds.commands.length, 'command') : null,
    holds.plugins.length ? counted(holds.plugins.length, 'plugin') : null,
    holds.servers.length ? counted(holds.servers.length, 'MCP server') : null,
  ].filter((part): part is string => part !== null);
}

export const profileCommand = (profile: Pick<Profile, 'own' | 'directory'>): string =>
  profile.own ? PROFILE_PROGRAM : `${PROFILE_FOLDER_SET_BY}=${shellWord(profile.directory)} ${PROFILE_PROGRAM}`;

export const profilesKept = (machine: string) => `profiles\n${machine}`;

const known = createStore<Record<string, Profile>>({});
const readAt = new Map<string, number>();
const keyOf = (machine: string, id: string) => `${machine}\n${id}`;

const FRESH = 30_000;

export function noteProfile(machine: string, profile: Profile): void {
  const key = keyOf(machine, profile.id);
  readAt.set(key, Date.now());
  known.set((state) => ({ ...state, [key]: profile }));
}

export const useKnownProfile = (machine: string, id: string): Profile | undefined =>
  useStore(known, (state) => state[keyOf(machine, id)]);

export function refreshProfile(source: ProfileSource, machine: string, id: string): void {
  const key = keyOf(machine, id);
  if (known.get()[key]?.account?.signedIn && Date.now() - (readAt.get(key) ?? 0) < FRESH) return;
  source.read(machine, id).then(
    (profile) => noteProfile(machine, profile),
    () => {},
  );
}
