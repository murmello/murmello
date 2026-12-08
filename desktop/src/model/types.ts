/** What the interface shows: this machine's agents, as its engine keeps them (`engine/source.ts` reads them). */

export type AgentStatus = 'needs-you' | 'working' | 'idle';
/** Which of the five tints an agent's face has. */
export type FaceTint = 1 | 2 | 3 | 4 | 5;

export interface Agent {
  id: string;
  name: string;
  face: FaceTint;
  /** The machine it runs on, by its id: `this` for this one. */
  machine: string;
  status: AgentStatus;
  /** The folder it was started in, a full path on its machine. */
  folder: string;
  /** Where it works: its worktree's folder, or the folder itself. */
  place: string;
  /** The branch it works on, and the branch its changes are compared with; empty outside a repository. */
  branch: string;
  base: string;
  /** Its shells whose program says it can't go on without the person, by the shell's name, each since when (ms).
   *  Answered in the shell itself. */
  waitingTerminals?: { session: string; since: number | null }[];
  /** It works in a worktree of its own, on a branch of its own, and not in the folder itself. */
  worktree: boolean;
  /** The coding agent it runs, by its type (`claude-code`), and the model and mode its conversation says. */
  runtime: string;
  model: string;
  /** How much it may do without asking, by the mode's name. */
  mode: string;
  /** Running it again: what it is called now ("Start", "Restart"), why it can't be done now or null, and whether it is
   *  in the middle of a turn, which running it again stops. */
  again?: { words: string; blocked: string | null; midTurn: boolean };
  /** What the engine noticed about its folder, oldest first. */
  notices?: FolderNotice[];
  /** The profile it is on, by its id (`model/profiles.ts`); the person's own settings when absent. */
  profile?: string;
}

/** Something the engine noticed about an agent's folder: a code (`folderNoticeWords`), where in the folder (empty for
 *  the folder itself), and when, in milliseconds since 1970. */
export interface FolderNotice {
  code: string;
  path: string;
  to?: string;
  at: number;
}

export interface Step {
  kind: 'read' | 'edit' | 'run';
  /** It hasn't finished yet. */
  running?: boolean;
  /** It failed: the tool said so, or its command ended with an error. */
  failed?: boolean;
  label: string;
  /** A path or a command, shown in the code face after the label. */
  code: string | null;
  detail: string | null;
  added: number;
  removed: number;
  /** A command's end: its exit code, and how long it ran in milliseconds. */
  exitCode?: number;
  durationMs?: number;
  /** The files it read or changed, as absolute paths. */
  paths?: string[];
  /** The pages on the web it published, by address. */
  published?: string[];
  /** What an edit changed, line by line, each change by its file; null rows where it was too long to work out. */
  diff?: { path: string; rows: import('./linediff.ts').DiffRow[] | null }[];
}

export type Answer = 'once' | 'always' | 'deny';

export type Entry =
  /** What was said to it: by the person, or, with `from`, by another agent on its board, by that agent's name. `event`
   *  is the number of its event in the conversation's log, where the conversation can be forked or rewound to it;
   *  `sending` while it is still on its way. */
  | { kind: 'mine'; id: string; text: string; from?: string; event?: number; sending?: true }
  /** `streaming` while its words are still arriving. `event` as for `mine`; `last` on the reply a turn ended with, once
   *  that turn is over or the person has said something since. */
  | { kind: 'say'; id: string; text: string; streaming: boolean; event?: number; last?: true }
  | { kind: 'steps'; id: string; steps: Step[] }
  /** May it run this command? `at` is when it asked, in milliseconds since 1970. */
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
  /** Which of these? The answer is the option picked. */
  | { kind: 'choice'; id: string; title: string; options: string[]; answer: string | null; at: number }
  /** Its coding agent refused for want of a sign-in: which one, by its type, and what was said last, to say again. */
  | { kind: 'not-connected'; id: string; runtime: string | null; again: string | null }
  /** What a turn spent, in a quiet line after it: tokens, cost and time. */
  | { kind: 'spent'; id: string; text: string }
  /** What the conversation says of itself, in a quiet line: a turn taken up again after a restart, a request declined. */
  | { kind: 'notice'; id: string; text: string }
  /** A visual the agent showed: its name and its SVG or HTML, drawn in a sealed frame. */
  | { kind: 'widget'; id: string; title: string; code: string }
  /** The files a turn changed, at its end: each with its lines added and removed, and the changes made to it. */
  | { kind: 'changed'; id: string; files: ChangedInTurn[] }
  /** Its reasoning, where its coding agent shows it: folded to a line, opened at a press. */
  | { kind: 'thought'; id: string; text: string }
  /** A subagent it set going: its task, its kind, how it is doing, what it is doing now, and what it found. */
  | { kind: 'subagent'; id: string; subagent: SubagentView }
  /** What a command said back, no model writing it: the command as typed up to its first space (`/usage`), and its
   *  text as the command wrote it. */
  | { kind: 'command'; id: string; name: string; text: string };

/** A file a turn changed: its path, its lines added and removed over the turn, and each change's rows in order. */
export interface ChangedInTurn {
  path: string;
  added: number;
  removed: number;
  changes: (import('./linediff.ts').DiffRow[] | null)[];
  /** What each change asked, in order: the text it replaced (`before`, empty for a file written whole) and its own. */
  edits: { before: string; after: string }[];
}

/** A subagent as the conversation and the info panel show it. */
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
  /** What the agent is doing right now, in a few words; null when it is not working. */
  working: string | null;
  /** When the turn that runs began, in milliseconds since 1970: the working line's clock. */
  since?: number;
  /** Why what was last sent didn't go through, in words: refused by the agent, or no link to it. */
  problem?: string;
  /** The coding agent's own commands, typed after a `/`, where it lists them. */
  commands?: RuntimeCommand[];
  /** Messages sent while it was busy, first first: each goes as a turn ends. */
  queued?: string[];
  /** Messages handed to the turn that runs and not read by it yet, first first: it reads them at its next step. */
  handed?: { id: string; text: string }[];
  /** Its coding agent can take the conversation back to before one of the person's messages. */
  rewinds?: boolean;
  /** Messages from elsewhere (a script, another agent) waiting for it to be idle. */
  held?: number;
  /** Its log goes on before what is shown, read as the person scrolls up; `readingEarlier` while a page is read. */
  earlier?: boolean;
  readingEarlier?: boolean;
  /** The models its coding agent offers, as it lists them, and the one it runs by its id. */
  models?: { id: string; name: string }[];
  modelId?: string;
  /** The efforts its model offers, the one chosen, and fast mode: null where its coding agent has none. */
  efforts?: { id: string; name: string }[];
  effortId?: string;
  fast?: boolean | null;
  /** Its plan, as its coding agent keeps it (Claude Code's to-do list): each step and how far it is. */
  plan?: { text: string; status: 'pending' | 'in_progress' | 'completed' }[];
  /** What it is thinking now, as it streams, while a turn runs. */
  thinkingNow?: string;
  /** Its subagents still at work. */
  subagentsRunning?: SubagentView[];
  /** How full its context is, and, once asked, what fills it; `tellsContext` where its coding agent can say. */
  context?: ContextUsage;
  tellsContext?: boolean;
  /** Its session's MCP servers once asked, and whether its coding agent can say them. */
  mcp?: McpServerView[];
  listsMcp?: boolean;
  /** Its MCP servers can be reconnected, turned off and on from here. */
  actsOnMcp?: boolean;
  /** Its coding agent can say the panels its own commands show (`Panel`). */
  panels?: boolean;
  /** A side question can be asked of it, apart from the conversation (`/btw`). */
  asides?: boolean;
  /** What it runs in the background, where its coding agent can say (`listsTasks`). */
  tasks?: BackgroundTaskView[];
  listsTasks?: boolean;
}

/** Something it runs in the background: a shell command (`shell`), a subagent (`agent`) or the coding agent's own
 *  kind, how it is, when it started and ended (ISO times), and its last lines of output. */
export interface BackgroundTaskView {
  id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  startedAt?: string;
  endedAt?: string;
  output?: string;
}

/** One of the coding agent's own `/` commands: what follows its name (`hint`), whether it is the coding agent's own
 *  (`builtin`) rather than a skill's or a plugin's, and the other names it answers to. */
export interface RuntimeCommand {
  name: string;
  description: string;
  hint?: string;
  builtin?: boolean;
  aliases?: string[];
}

/** One of a session's MCP servers: how it is (`connected`, `failed`, `needs-auth`, `pending`, `disabled`), how it is
 *  reached (`stdio`, `http`, `sse`, `sdk`…) and where it was set up (`user`, `project`, `local`, `plugin`…). */
export interface McpServerView {
  name: string;
  status: string;
  tools?: number;
  version?: string;
  error?: string;
  type?: string;
  scope?: string;
}

/** The panels a coding agent's own commands show, by the name it is asked for. */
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

/** What one of those commands shows, as sections of rows: a label, its value, a note under it, and how full it is
 *  (`meter`, 0 to 1) in a tone. */
export interface Panel {
  name: string;
  sections: {
    title?: string;
    rows: { label: string; value?: string; note?: string; meter?: number; tone?: 'good' | 'warn' | 'bad' }[];
  }[];
}

/** How full an agent's context is, in tokens, and what fills it (its coding agent's own breakdown, once asked). */
export interface ContextUsage {
  used: number;
  size: number;
  parts?: { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' }[];
  files?: { path: string; tokens: number }[];
  skills?: { name: string; tokens: number }[];
  servers?: { name: string; tokens: number }[];
}

/** A folder on a machine that what was typed could become, written as the interface writes one (`~/code`). */
export interface FoundFolder {
  path: string;
  /** It is a repository's top folder. */
  repository: boolean;
}

/** A file or folder of an agent's found by part of its name, its path from the top of its work. */
export interface FileMatch {
  path: string;
  kind: 'file' | 'folder';
}

export interface DiffLine {
  kind: 'same' | 'plus' | 'minus';
  /** The line's number in the file. */
  n: number;
  text: string;
}

export interface ChangedFile {
  path: string;
  status: 'new' | 'edited' | 'deleted';
  added: number;
  removed: number;
  lines: DiffLine[];
  /** Where each part of it git counts apart begins in `lines`, with git's header for it: a part is put back by its
   *  place among them and that header. */
  hunks?: { header: string; at: number }[];
  /** Its lines were left out because the diff is too large to show: `lines` is empty, the counts still hold. */
  cut?: boolean;
}

/** One of a branch's commits since it left the branch it is compared with, newest first. */
/** What Changes shows: everything since the branch left the one it is compared with, what changed in the folder since
 *  the agent's turn began (the one in progress, else its last), only what isn't committed yet, or a run of the branch's
 *  commits as one (newest and oldest the same for one commit alone). */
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
  /** The program it is running, or null when it is at its prompt. */
  program: string | null;
  port: number | null;
  /** What it has written so far, as the program wrote it. */
  output: string;
}

export interface WebPage {
  address: string;
  port: number;
  consoleErrors: number;
}

/** A branch of the repository an agent works in. */
export interface Branch {
  /** Its name. One that is only on the remote the copy came from begins with the remote's name: `origin/main`. */
  name: string;
  remote: boolean;
  /** The remote branch a local one follows, if it follows one. */
  upstream: string | null;
  /** How many commits it has that the branch it follows lacks, and how many that one has that it lacks. */
  ahead: number;
  behind: number;
}

/** A pull request of an agent's repository, as GitHub says it. */
export interface PullRequestInfo {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  base: string;
  head: string;
  /** Whether it merges cleanly: `conflicting` when not, `unknown` while GitHub works it out. */
  mergeable: 'mergeable' | 'conflicting' | 'unknown';
  /** What its reviews decided: null where none is required. */
  review: 'approved' | 'changes' | 'required' | null;
  /** Its checks: `workflow` is the workflow a job is of, where it is one; the times, when it began and ended. */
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
  /** When it was opened. */
  opened: string;
  /** Its merge: when, by whom, and the commit it left on the base; null unless it is merged. */
  merged: { at: string; by: string; commit: string | null } | null;
}

/** One of the pull requests asked from a branch, as a list of them names it. */
export interface PullRequestBrief {
  number: number;
  title: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  base: string;
}

/** A workflow run a merge started on the branch it went into: a GitHub Actions workflow, run once. */
export interface WorkflowRun {
  id: string;
  /** The workflow's name: "CI", "Deploy". */
  workflow: string;
  /** `cancelled`: stopped before it ended, by a person or by a later run taking its place. */
  state: 'queued' | 'running' | 'pass' | 'fail' | 'cancelled' | 'skipped';
  url: string;
  /** When it began and, once it ended, when. */
  started: string | null;
  ended: string | null;
}

/** What the Pull request tab shows of an agent's repository. */
export interface PullRequestShown {
  /** The one shown; null when the branch has none. */
  pullRequest: PullRequestInfo | null;
  /** The repository is on GitHub. */
  github: boolean;
  /** The branch the repository is on; null when it is on none. */
  branch: string | null;
  /** Every pull request asked from the same branch as the one shown, itself among them, the latest first. */
  all: PullRequestBrief[];
  /** What the merge of the one shown started; null unless it is merged, or when it couldn't be read. */
  runs: WorkflowRun[] | null;
}

/** An agent that works in a worktree: its folder, or where its session is now, is in it. */
export interface WorktreeAgent {
  id: string;
  name: string;
  /** It has ended: it works there no more, though started again it would. */
  ended: boolean;
}

/** One worktree of a repository: its folder, the branch checked out there, which it is, and what it holds, as the
 *  engine last said. What an engine doesn't say is null or empty here: not known, never "nothing". */
export interface GitWorktree {
  path: string;
  branch: string | null;
  /** The repository's main folder. */
  main: boolean;
  /** The one the agent works in. */
  here: boolean;
  locked: boolean;
  /** Its folder is gone: git lists it until it is removed. */
  gone: boolean;
  /** How many of its files are changed or new and not committed; null when not known. */
  uncommitted: number | null;
  /** The first of them, each as git's status says it: two letters, then the file. */
  changed: string[];
  /** Commits it holds that the default branch lacks; null when not known. */
  ahead: number | null;
  /** On no branch: commits it holds that no branch does, which go with it. */
  loose: number;
  /** When its last commit was made; null when not known. */
  committedAt: number | null;
  agents: WorktreeAgent[];
  /** The programs running in it, by name, where its computer says. */
  programs: string[];
}

/** What becomes of what a worktree holds uncommitted as it is removed: committed to its branch first, under a
 *  message, or gone with its folder. */
export type UncommittedWork = { commit: string } | 'discard';

/** An agent's own worktree, where it keeps its work apart: its branch, the branch it lands on, how far apart the two are,
 *  what happens when it finishes a turn, and how its work lands. */
export interface WorktreeState {
  branch: string;
  base: string;
  ahead: number;
  behind: number;
  /** Files changed and not committed yet. */
  changed: number;
  /** Files a landing or an update left in conflict. */
  conflicts: string[];
  /** When it finishes a turn: ask the person, land at once, or keep it apart. */
  finish: 'ask' | 'turn' | 'keep';
  method: 'merge' | 'squash';
}

/** The worktree a new agent asks for. */
export interface WorktreeAsk {
  /** Started from the folder's current branch, the repository's default one, or a branch by its name. */
  base: 'current' | 'default' | { branch: string };
  /** Its branch's name; empty for the engine's, `murmello/` and the agent's name. */
  branch: string;
  finish: WorktreeState['finish'];
  /** How its committed work lands on its base; the engine's own way when absent. */
  method?: WorktreeState['method'];
}

export interface Workspace {
  changes: ChangedFile[];
  /** The branches of the repository the agent works in, its own copy's first; none when its folder is not one. */
  branches: Branch[];
  terminals: TerminalInfo[];
  page: WebPage | null;
  /** The repository its changes are of; null when its folder is not one; absent until its changes were read once. */
  repository?: string | null;
  /** Why its changes couldn't be read the last time, in words: `changes` and what goes with them are then what the
   *  read before it found. Null or absent once they are read. */
  changesProblem?: string | null;
  /** Commits on this branch that are not pushed yet. */
  unpushed: number;
  /** The branch's commits since it left the one it is compared with. */
  commits?: CommitInfo[];
  /** The branch Changes compares with: the one the person chose, else the usual one; null when none. */
  base?: string | null;
  /** The branch Changes compares with when the person chose none, the one the work will land in, and why it is that
   *  one: the base of the branch's open pull request, the branch the agent's worktree started from, or the
   *  repository's default branch. Null when its folder is not a repository. */
  usual?: { base: string | null; from: 'pull-request' | 'worktree' | 'default' } | null;
  /** The turn whose changes Changes can show alone, by when it began; null when the engine kept nothing of the folder
   *  as it began. */
  turn?: { at: string } | null;
  /** The branch its folder is on; null when none, or when it is not a repository. */
  branch?: string | null;
  /** What Changes shows; all the branch's changes when not said. */
  shown?: ChangesShown;
  /** Some file's lines were left out of `changes` because the diff is too large to show whole. */
  truncated?: boolean;
  /** Its own worktree; null when it has none. */
  worktree?: WorktreeState | null;
}

/** A coding agent this machine has, and how much an agent of it may do without asking. */
export interface Runtime {
  /** Its type, as the engine names it (`claude-code`). */
  type: string;
  name: string;
  /** Its version here; null when it isn't installed. */
  installed: string | null;
  /** Whether the engine drives the version installed. */
  usable: boolean;
  /** The models its installed version offers, once the engine has asked it; empty until then. */
  models: { id: string; name: string; efforts?: string[] }[];
  /** Each mode by its id, its name and what it means. */
  modes: { id: string; name: string; means: string }[];
  /** The mode an agent begins in. */
  defaultMode: string;
  /** Whether an agent of it can be made sandboxed. */
  sandbox: boolean;
  /** Its releases, for one the engine keeps its own copy of; null for one the person installs. */
  update: RuntimeUpdate | null;
}

/** How a coding agent the engine holds is kept up to date. */
export interface RuntimeUpdate {
  /** The engine looks for newer releases on its own. */
  auto: boolean;
  /** A newer release is being looked for, fetched or checked now. */
  checking: boolean;
  /** A newer release that failed its check, and why: the one installed stays in use. */
  held: { version: string; reason: string } | null;
  /** When newer releases were last looked for, in milliseconds since 1970. */
  checkedAt: number | null;
  /** Why the last look learned nothing. */
  problem: string | null;
}

/** What starting an agent asks for. */
export interface NewAgent {
  /** What it should do: its first message. */
  task: string;
  /** The person's own name for it, which it keeps; null for one that its session's title names. */
  name: string | null;
  /** What it is called until its session has a title, where it has no name: its first message, cut short. */
  title?: string;
  runtime: string;
  /** The machine it runs on, by its id; this one when absent. */
  machine?: string;
  /** The mode its conversation begins in, by its id; its runtime's own when absent. */
  mode?: string;
  folder: string;
  /** A worktree of its own in the folder's repository, or `false` for the folder itself. */
  worktree: WorktreeAsk | false;
  /** Made sandboxed: its shell commands confined. Only for a runtime that offers it. */
  sandbox?: boolean;
  /** Its first model and effort; its coding agent's own default for one left out. */
  model?: { model?: string; effort?: string };
  /** The profile it is made on, by its id (`model/profiles.ts`); the person's own settings when absent. */
  profile?: string;
  /** Its folder isn't offered as where the next agent starts: one that is no project, as a profile's own is. */
  forgetFolder?: boolean;
}

/** An agent that has ended, which the page calls archived: nothing of it runs, but its folder, worktree and
 *  conversation stay, so it can be started again, until its engine removes it. */
export interface EndedAgent {
  id: string;
  name: string;
  face: FaceTint;
  folder: string;
  /** When it ended, in milliseconds since 1970, where the engine says. */
  endedAt: number | null;
  /** It works in a worktree of its own, whose checkout goes when it is deleted. */
  worktree: boolean;
  /** What its worktree holds that hasn't landed, as its engine last read it: it is kept while it holds either. */
  holds: 'changes' | 'commits' | null;
  /** When its engine removes it, in milliseconds since 1970; null while it holds work, and on an engine that
   *  removes none. */
  removedAt: number | null;
}

export interface World {
  /** Whether the engine answers, and why not when it doesn't. */
  engine: {
    reached: boolean;
    problem: string | null;
    version: string | null;
    /** How many days it keeps an archived agent before removing it; absent where it removes none. */
    keptDays?: number;
  };
  agents: Agent[];
  /** The agents that have ended, the latest to end first: started again, or deleted for good. */
  ended: EndedAgent[];
  /** This machine's Workspace agent: the side chat that sees and directs the others. Never among `agents` or `ended`;
   *  null until this machine's engine has one. */
  workspaceAgent: Agent | null;
  conversations: Record<string, Conversation>;
  workspaces: Record<string, Workspace>;
  runtimes: Runtime[];
  /** The machines whose engines the app reaches, this one first. */
  machines: Machine[];
}

/** A machine the app reaches: this one, or another over SSH, with whether its engine is reached now. */
export interface Machine {
  /** `this` for this machine. */
  id: string;
  name: string;
  kind: 'this' | 'ssh';
  /** What SSH is given to reach it. */
  host: string | null;
  state: 'connecting' | 'ready' | 'failed';
  problem: string | null;
  /** What the person can do when it refused the sign-in: sign in there once with their `password`, or, where it
   *  takes keys only, add this computer's `key` there by hand. */
  needs: 'password' | 'key' | null;
  /** What its agents need and it lacks. */
  missing: string[];
  /** Its engine's version, while it is reached. */
  version: string | null;
}
