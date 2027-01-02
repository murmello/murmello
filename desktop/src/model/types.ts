import type { ComputerNow } from './computer.ts';
import type { Leads, StartedBy } from './leads.ts';
import type { MountedRepository, RepositoryHeld, RepositoryNamed, RepositoryWait } from './repositories.ts';
import type { RepositoryAsks } from './sandbox.ts';

export type AgentStatus = 'needs-you' | 'working' | 'failed' | 'idle';

export interface Agent {
  id: string;
  name: string;
  machine: string;
  status: AgentStatus;
  starting?: boolean;
  failure?: string;
  doing?: string;
  changedAt?: number;
  sandboxed?: boolean;
  guest?: boolean;
  owner?: string;
  mine?: boolean;
  branching?: { most: number };
  branchedFrom?: { agent: string; owner?: string; over?: boolean };
  folder: string;
  place: string;
  branch: string;
  base: string;
  waitingTerminals?: { session: string; since: number | null }[];
  waitingEgress?: EgressWait[];
  waitingRepositories?: RepositoryWait[];
  mounts?: MountedRepository[];
  waitingSandbox?: RepositoryAsks;
  heldTask?: HeldTask;
  worktree: boolean;
  stackedOn?: string;
  reads?: string[];
  leads?: Leads;
  startedBy?: StartedBy;
  runtime: string;
  model: string;
  mode: string;
  notices?: FolderNotice[];
  profile?: string;
  command?: string[];
  computer?: { app: string; state: ComputerNow };
}

export interface HeldTask {
  text: string;
  asks: string | null;
  unsent: string | null;
}

export interface EgressWait {
  id: string;
  host: string;
  port: number;
  since: number | null;
}

export type EgressAnswer = 'hour' | 'always' | 'no';

export interface FolderNotice {
  code: string;
  path: string;
  to?: string;
  at: number;
}

export interface Step {
  kind: 'read' | 'edit' | 'run';
  running?: boolean;
  failed?: boolean;
  label: string;
  code: string | null;
  detail: string | null;
  added: number;
  removed: number;
  exitCode?: number;
  durationMs?: number;
  paths?: string[];
  published?: string[];
  diff?: { path: string; rows: import('./linediff.ts').DiffRow[] | null }[];
}

export type Answer = 'once' | 'always' | 'deny';

export type Entry =
  | { kind: 'mine'; id: string; text: string; from?: string; event?: number; sending?: true }
  | { kind: 'say'; id: string; text: string; streaming: boolean; event?: number; last?: true }
  | { kind: 'steps'; id: string; steps: Step[] }
  | {
      kind: 'ask';
      id: string;
      title: string;
      command: string;
      where: string;
      always: string;
      answer: Answer | null;
      at: number;
    }
  | { kind: 'choice'; id: string; title: string; options: string[]; answer: string | null; at: number }
  | { kind: 'not-connected'; id: string; runtime: string | null; again: string | null }
  | { kind: 'spent'; id: string; text: string }
  | { kind: 'notice'; id: string; text: string }
  | { kind: 'widget'; id: string; title: string; code: string }
  | { kind: 'changed'; id: string; files: ChangedInTurn[] }
  | { kind: 'thought'; id: string; text: string }
  | { kind: 'subagent'; id: string; subagent: SubagentView }
  | { kind: 'command'; id: string; name: string; text: string };

export interface ChangedInTurn {
  path: string;
  added: number;
  removed: number;
  changes: (import('./linediff.ts').DiffRow[] | null)[];
  edits: { before: string; after: string }[];
}

export interface SubagentView {
  id: string;
  task: string;
  type: string | null;
  state: 'running' | 'done' | 'failed' | 'stopped';
  step: string | null;
  result: string | null;
  startedAt: number;
  endedAt: number | null;
}

export type Question = Extract<Entry, { kind: 'ask' | 'choice' }>;

export interface Conversation {
  entries: Entry[];
  working: string | null;
  since?: number;
  problem?: string;
  commands?: RuntimeCommand[];
  queued?: string[];
  handed?: { id: string; text: string }[];
  rewinds?: boolean;
  held?: number;
  earlier?: boolean;
  readingEarlier?: boolean;
  models?: { id: string; name: string }[];
  modelId?: string;
  efforts?: { id: string; name: string }[];
  effortId?: string;
  fast?: boolean | null;
  plan?: { text: string; status: 'pending' | 'in_progress' | 'completed' }[];
  thinkingNow?: string;
  subagentsRunning?: SubagentView[];
  context?: ContextUsage;
  tellsContext?: boolean;
  mcp?: McpServerView[];
  listsMcp?: boolean;
  actsOnMcp?: boolean;
  panels?: boolean;
  asides?: boolean;
  tasks?: BackgroundTaskView[];
  listsTasks?: boolean;
}

export interface BackgroundTaskView {
  id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  startedAt?: string;
  endedAt?: string;
  output?: string;
}

export interface RuntimeCommand {
  name: string;
  description: string;
  hint?: string;
  builtin?: boolean;
  aliases?: string[];
}

export interface McpServerView {
  name: string;
  status: string;
  tools?: number;
  version?: string;
  error?: string;
  type?: string;
  scope?: string;
}

export type PanelName =
  | 'usage'
  | 'status'
  | 'memory'
  | 'hooks'
  | 'skills'
  | 'permissions'
  | 'plugins'
  | 'sandbox'
  | 'output-styles';

export interface Panel {
  name: string;
  sections: {
    title?: string;
    rows: { label: string; value?: string; note?: string; meter?: number; tone?: 'good' | 'warn' | 'bad' }[];
  }[];
}

export interface ContextUsage {
  used: number;
  size: number;
  parts?: { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' }[];
  files?: { path: string; tokens: number }[];
  skills?: { name: string; tokens: number }[];
  servers?: { name: string; tokens: number }[];
}

export interface FoundFolder {
  path: string;
  repository: boolean;
}

export interface FileMatch {
  path: string;
  kind: 'file' | 'folder';
}

export interface DiffLine {
  kind: 'same' | 'plus' | 'minus';
  n: number;
  text: string;
}

export interface ChangedFile {
  path: string;
  status: 'new' | 'edited' | 'deleted';
  added: number;
  removed: number;
  lines: DiffLine[];
  hunks?: { header: string; at: number }[];
  cut?: boolean;
}

export type ChangesShown =
  | { kind: 'all' }
  | { kind: 'turn' }
  | { kind: 'uncommitted' }
  | { kind: 'commits'; newest: string; oldest: string };

export interface CommitInfo {
  sha: string;
  short: string;
  subject: string;
  author: string;
}

export interface TerminalInfo {
  id: string;
  name: string;
  program: string | null;
  port: number | null;
  output: string;
}

export interface WebPage {
  address: string;
  port: number;
  consoleErrors: number;
}

export interface Branch {
  name: string;
  remote: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  base: string;
  head: string;
  mergeable: 'mergeable' | 'conflicting' | 'unknown';
  review: 'approved' | 'changes' | 'required' | null;
  checks: {
    name: string;
    workflow: string | null;
    state: 'pass' | 'fail' | 'pending' | 'skipped';
    url: string | null;
    started: string | null;
    ended: string | null;
  }[];
  reviews: { author: string; state: string; body: string; at: string }[];
  comments: { author: string; body: string; at: string; url: string | null }[];
  additions: number;
  deletions: number;
  files: number;
  author: string;
  body: string;
  opened: string;
  merged: { at: string; by: string; commit: string | null } | null;
}

export interface PullRequestBrief {
  number: number;
  title: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  base: string;
}

export interface WorkflowRun {
  id: string;
  workflow: string;
  state: 'queued' | 'running' | 'pass' | 'fail' | 'cancelled' | 'skipped';
  url: string;
  started: string | null;
  ended: string | null;
}

export interface PullRequestShown {
  pullRequest: PullRequestInfo | null;
  github: boolean;
  branch: string | null;
  all: PullRequestBrief[];
  runs: WorkflowRun[] | null;
}

export interface WorktreeAgent {
  id: string;
  name: string;
  ended: boolean;
}

export interface GitWorktree {
  path: string;
  branch: string | null;
  main: boolean;
  here: boolean;
  locked: boolean;
  gone: boolean;
  uncommitted: number | null;
  changed: string[];
  ahead: number | null;
  loose: number;
  committedAt: number | null;
  agents: WorktreeAgent[];
  programs: string[];
}

export type UncommittedWork = { commit: string } | 'discard';

export interface WorktreeState {
  branch: string;
  base: string;
  ahead: number;
  behind: number;
  changed: number;
  conflicts: string[];
  method: 'merge' | 'squash';
}

export interface WorktreeAsk {
  base: 'current' | 'default' | { branch: string };
  branch: string;
  finish: 'ask' | 'turn' | 'keep';
  method?: WorktreeState['method'];
}

export interface Workspace {
  changes: ChangedFile[];
  branches: Branch[];
  terminals: TerminalInfo[];
  page: WebPage | null;
  held?: RepositoryHeld[];
  at?: string;
  repository?: string | null;
  changesProblem?: string | null;
  unpushed: number;
  commits?: CommitInfo[];
  base?: string | null;
  usual?: { base: string | null; from: 'pull-request' | 'worktree' | 'default' } | null;
  turn?: { at: string } | null;
  branch?: string | null;
  shown?: ChangesShown;
  truncated?: boolean;
  worktree?: WorktreeState | null;
}

export interface Runtime {
  type: string;
  name: string;
  installed: string | null;
  usable: boolean;
  models: { id: string; name: string; efforts?: string[] }[];
  modes: { id: string; name: string; means: string }[];
  defaultMode: string;
  sandbox: boolean;
  update: RuntimeUpdate | null;
}

export interface RuntimeUpdate {
  auto: boolean;
  checking: boolean;
  held: { version: string; reason: string } | null;
  checkedAt: number | null;
  problem: string | null;
}

export interface NewAgent {
  task: string;
  name: string | null;
  title?: string;
  runtime: string;
  machine?: string;
  mode?: string;
  folder: string;
  worktree: WorktreeAsk | false;
  stackedOn?: string;
  repositories?: RepositoryNamed[];
  sandbox?: false | 'standard' | 'read-only';
  model?: { model?: string; effort?: string };
  profile?: string;
  forgetFolder?: boolean;
  command?: string[];
}

export interface EndedAgent {
  id: string;
  name: string;
  machine: string;
  startedBy?: StartedBy;
  folder: string;
  endedAt: number | null;
  worktree: boolean;
  holds: 'changes' | 'commits' | null;
  removedAt: number | null;
  command?: string[];
  heldTask?: HeldTask;
}

export interface World {
  engine: {
    reached: boolean;
    problem: string | null;
    version: string | null;
    keptDays?: number;
  };
  agents: Agent[];
  ended: EndedAgent[];
  workspaceAgent: Agent | null;
  conversations: Record<string, Conversation>;
  workspaces: Record<string, Workspace>;
  runtimes: Runtime[];
  machines: Machine[];
}

export interface Machine {
  id: string;
  name: string;
  kind: 'this' | 'ssh' | 'cloud';
  host: string | null;
  state: 'connecting' | 'ready' | 'failed' | 'asleep';
  problem: string | null;
  needs: 'password' | 'key' | 'engine' | null;
  missing: string[];
  version: string | null;
  guest: boolean;
  unshared: boolean;
  team: string | null;
  note: string | null;
}
