import { createStore, useStore } from './store.ts';

/**
 * Profiles: what agents are made on. A profile is a settings folder of Claude Code's own that a machine's engine
 * keeps: an agent made on one reads its settings, instructions, skills, subagents, commands, plugins and MCP servers
 * from it, and keeps its conversations and its sign-in there. The person's own settings folder is listed with them
 * (`own`): what an agent made on no profile is on.
 */

/** What the person's own settings folder is named as, where a profile is. */
export const OWN_PROFILE = 'own';
/** The Workspace agent's profile: the engine's own, on every machine. Every agent on it is a Workspace agent. */
export { workspaceProfile as WORKSPACE_PROFILE } from '@murmello/contract';
/** The coding agent profiles are of. */
export const PROFILE_RUNTIME = 'claude-code';

/** Who a profile is signed in as, as its coding agent says it. */
export interface ProfileAccount {
  signedIn: boolean;
  /** How, in the coding agent's own word: a claude.ai sign-in, an API key, a cloud's own. */
  method: string | null;
  email: string | null;
  organization: string | null;
  subscription: string | null;
}

/** What a profile's folder holds that an agent on it starts with, by name. */
export interface ProfileHolds {
  instructions: boolean;
  skills: string[];
  subagents: string[];
  commands: string[];
  /** The plugins its settings turn on, each as `name@marketplace`. */
  plugins: string[];
  /** Its MCP servers. */
  servers: string[];
}

export interface Profile {
  /** `own` for the person's own settings folder. */
  id: string;
  name: string;
  own: boolean;
  /** The Workspace agent's: the engine's own, never renamed or deleted. */
  workspace: boolean;
  /** Its settings folder, a full path on its machine. */
  directory: string;
  /** How many agents on its machine are on it. */
  agents: number;
  /** Null when the coding agent didn't say, or isn't installed there. */
  account: ProfileAccount | null;
  holds: ProfileHolds;
  /** The sign-in under way for it: the address to open, once the coding agent has said it. */
  signIn: { url: string | null } | null;
}

/** A machine's profiles and what the person does to them, each through that machine's engine. Each rejects with
 *  words. */
export interface ProfileSource {
  /** The person's own first, then the engine's, the oldest first. */
  list(machine: string): Promise<Profile[]>;
  read(machine: string, id: string): Promise<Profile>;
  /** A new profile: empty, or a copy of the one `from` names (never its conversations or its sign-in). */
  create(machine: string, name: string, from: string | null): Promise<Profile>;
  rename(machine: string, id: string, name: string): Promise<Profile>;
  /** Removes a profile and its folder; refused while an agent is on it. */
  remove(machine: string, id: string): Promise<void>;
  /** Starts its sign-in, the coding agent's own, or answers the one under way: the address to open, where said. */
  signIn(machine: string, id: string): Promise<string | null>;
  /** Gives the sign-in under way the code the browser showed. */
  giveCode(machine: string, id: string, code: string): Promise<void>;
  cancelSignIn(machine: string, id: string): Promise<void>;
  signOut(machine: string, id: string): Promise<void>;
  /** Whether a profile's folder can be shown in Finder: its machine is this one, in the app. */
  shows(machine: string): boolean;
  /** Shows a profile's folder in Finder. */
  show(profile: Profile): void;
  /** Opens a sign-in's address in the person's browser on this computer. */
  open(url: string): void;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Who a profile is signed in as, in a few words. */
export function accountWords(profile: Profile): string {
  const account = profile.account;
  if (!account) return 'Sign-in not known';
  if (!account.signedIn) return 'Not signed in';
  const plan = account.subscription ? ` · ${capital(account.subscription)}` : '';
  if (account.email) return `Signed in as ${account.email}${plan}`;
  return account.method ? `Signed in with ${account.method}` : 'Signed in';
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What a profile holds, each kind with how many, as the parts of one line; none for an empty one. */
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

/** What a machine's list of profiles is kept under (`model/kept.ts`), for every place that shows it. */
export const profilesKept = (machine: string) => `profiles\n${machine}`;

/** The profiles last read, by machine and id: what an agent's reply box shows of the one it is on, and what a card
 *  that changes one tells the rest of the window. */
const known = createStore<Record<string, Profile>>({});
const readAt = new Map<string, number>();
const keyOf = (machine: string, id: string) => `${machine}\n${id}`;

/** How long a profile read as signed in is taken at its word, in milliseconds. */
const FRESH = 30_000;

/** Keeps a profile as just read. */
export function noteProfile(machine: string, profile: Profile): void {
  const key = keyOf(machine, profile.id);
  readAt.set(key, Date.now());
  known.set((state) => ({ ...state, [key]: profile }));
}

/** A profile as last read, if it was. */
export const useKnownProfile = (machine: string, id: string): Profile | undefined =>
  useStore(known, (state) => state[keyOf(machine, id)]);

/** Reads a profile again and keeps it, unless it was read as signed in a moment ago. A machine that doesn't answer
 *  (an engine without profiles) leaves it as it was. */
export function refreshProfile(source: ProfileSource, machine: string, id: string): void {
  const key = keyOf(machine, id);
  if (known.get()[key]?.account?.signedIn && Date.now() - (readAt.get(key) ?? 0) < FRESH) return;
  source.read(machine, id).then(
    (profile) => noteProfile(machine, profile),
    () => {},
  );
}
