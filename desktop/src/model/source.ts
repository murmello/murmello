import type { Editor } from '../../shell/bridge.ts';
import type { AgentFiles } from './files.ts';
import type { ProfileSource } from './profiles.ts';
import type { Store } from './store.ts';
import type {
  Agent,
  Answer,
  ChangesShown,
  FileMatch,
  FoundFolder,
  GitWorktree,
  NewAgent,
  Panel,
  PanelName,
  PullRequestShown,
  UncommittedWork,
  WorktreeState,
  World,
} from './types.ts';
import type { BrowserSource, Port } from './web.ts';

/** A terminal reached live: its own bytes both ways. */
export interface TerminalLink {
  /** What the person typed. */
  send(text: string): void;
  resize(cols: number, rows: number): void;
  /** Each returns the call that stops listening. `onClose` says why, in words, when it was refused or lost. */
  onOutput(listener: (bytes: Uint8Array) => void): () => void;
  onClose(listener: (why: string) => void): () => void;
  close(): void;
}

/** What a terminal's program says as it waits for the person, in its own words, and what it needs. */
export interface TerminalWait {
  title: string | null;
  says: string | null;
  kind: 'permission' | 'question' | 'auth' | null;
}

/** Where the world comes from and what the person can do to it: this machine's engine (`engine/source.ts`). */
/** How a change to an agent's branches went: made; nothing to make, since it was so already; or refused, the reason
 *  said where the person sees it. */
export type BranchOutcome = 'done' | 'nothing' | 'refused';

export interface Source {
  world: Store<World>;
  /** The folders on a machine that what was typed could become, as that machine's engine finds them: for a path, the
   *  folders inside it when it ends at a folder (`~`, the person's own folder, or anything ending in `/`), and otherwise
   *  those beside it whose names begin as its last part does, then deeper ones; for a name, the folders under the
   *  person's home that hold it. `indexing` while that engine is still building its first index, when asking again
   *  shortly may find more. None from an engine that can't say. */
  folders(typed: string, machine: string): Promise<{ folders: FoundFolder[]; indexing: boolean }>;
  /** The repository a folder is in, as its top folder, or null when it is in none. */
  repository(folder: string): Promise<string | null>;
  /** A thumbnail the system draws of an agent's attachment, where the agent is on this machine; null else. */
  thumbnail?(agent: string, path: string): Promise<string | null>;
  /** A folder's branches on this machine, the one checked out first. */
  branches(folder: string): Promise<{ current: string | null; branches: string[] }>;
  /** Make and start an agent; the answer is its id, once it exists. Rejects with words. */
  createAgent(spec: NewAgent): Promise<string>;
  /** The profiles agents are made on, a machine's at a time. */
  profiles: ProfileSource;
  /** Asks this machine's engine for its Workspace agent (`World.workspaceAgent`): the one there is, or a new one.
   *  Rejects with words. */
  openWorkspaceAgent(): Promise<void>;
  /** Says a view of the Workspace agent's chat shows, or no longer does: its conversation stays open while one
   *  does. */
  showWorkspaceAgent(shown: boolean): void;
  /** Say something to an agent. */
  send(agent: string, text: string): void;
  /** Answer what an agent asked before going on. */
  answer(agent: string, ask: string, answer: Answer): void;
  /** Pick one of the options an agent offered. */
  choose(agent: string, ask: string, option: string): void;
  /** Stop what an agent is doing right now. */
  stop(agent: string): void;
  /** Change the model an agent uses, how much it may do without asking, or the branch its changes are compared with. */
  setAgent(
    agent: string,
    patch: Partial<Pick<Agent, 'model' | 'mode' | 'base'>> & { effort?: string; fast?: boolean },
  ): void;
  /** Whether the engine keeps a coding agent up to date on its own. */
  setRuntimeUpdate(runtime: string, auto: boolean): Promise<void>;
  /** Looks for a newer release of a coding agent now. */
  checkRuntimeUpdate(runtime: string): Promise<void>;
  /** Put an agent's folder on another branch. One that is only on the remote is brought in first, under its own
   *  name. What is not committed comes along. */
  switchBranch(agent: string, branch: string): Promise<BranchOutcome>;
  /** Start a branch from another one and put the agent's folder on it. */
  createBranch(agent: string, name: string, from: string): Promise<BranchOutcome>;
  /** Give one of the copy's own branches another name. */
  renameBranch(agent: string, branch: string, name: string): Promise<BranchOutcome>;
  /** Delete one of the copy's own branches; never the one the folder is on. */
  deleteBranch(agent: string, branch: string): Promise<BranchOutcome>;
  /** Bring another branch's commits into the one the agent's folder is on. */
  mergeBranch(agent: string, from: string): Promise<BranchOutcome>;
  /** Move the commits of the branch the folder is on onto the end of another. */
  rebaseOnto(agent: string, onto: string): Promise<BranchOutcome>;
  /** Fetch every remote of an agent's repository. */
  fetchGit(agent: string): void;
  /** Pull the branch its folder is on, rebased onto the one it follows. */
  pullGit(agent: string): void;
  /** Push the branch its folder is on. */
  pushGit(agent: string): void;
  /** Its repository's worktrees, its main folder first; null when it has no repository. */
  worktrees(agent: string): Promise<GitWorktree[] | null>;
  /** Another worktree of its repository on a branch (started from `from` when the repository lacks it). */
  addWorktree(agent: string, branch: string, from: string): Promise<GitWorktree[] | null>;
  /** Removes a worktree's folder; its branch stays. Refused while something in it isn't committed, unless
   *  `uncommitted` says what becomes of it, and while an agent that hasn't ended works there. */
  removeWorktree(agent: string, path: string, uncommitted?: UncommittedWork): Promise<GitWorktree[] | null>;
  /** What a worktree takes on disk, in bytes; null when it couldn't be measured. */
  worktreeSize(agent: string, path: string): Promise<number | null>;
  /** Whether a pull request can be opened from where it works: this computer's GitHub CLI there and signed in. */
  pullRequestsReady(agent: string): Promise<'ready' | 'missing' | 'signed-out' | null>;
  /** A pull request of `head` into `base`, pushed first: its address, and whether it was open already. */
  openPullRequest(
    agent: string,
    request: { head: string; base: string; title: string; body: string; draft: boolean },
  ): Promise<{ url: string; existed: boolean }>;
  /** Pull request `number` of its repository, or with none the one of the branch its folder is on, with the others
   *  of that branch and what its merge started; or why it can't be read: no GitHub CLI there, or one signed in to no
   *  one. */
  pullRequest(agent: string, number?: number): Promise<PullRequestShown | { gh: 'missing' | 'signed-out' }>;
  /** Merge pull request `number`; what there is to show after. */
  mergePullRequest(agent: string, number: number, method: 'merge' | 'squash' | 'rebase'): Promise<PullRequestShown>;
  /** Mark pull request `number`, a draft, ready for review; what there is to show after. */
  undraftPullRequest(agent: string, number: number): Promise<PullRequestShown>;
  /** Commit an agent's changes under a message. */
  commit(agent: string, message: string): void;
  /** Throw away a file's changes: true once the file is back as it was; a refusal is said where the person sees it,
   *  and answers false. */
  discard(agent: string, path: string): Promise<boolean>;
  /** Put one part of a file's changes back, by its place among the file's `hunks`. */
  revertPart(agent: string, path: string, hunk: number): void;
  /** What Changes shows of an agent's work: all of it, its last turn's, what isn't committed yet, or a run of its
   *  commits. */
  showChanges(agent: string, shown: ChangesShown): void;
  /** Reads an agent's changes, branches and shells again now, without waiting for the next time they are read. Done
   *  once a read that began after the ask has ended; rejects with words when the changes couldn't be read. */
  refreshChanges(agent: string): Promise<void>;
  /** Open one more shell beside an agent; the answer is its id. */
  newTerminal(agent: string): string | null;
  /** Close one of an agent's shells: it ends with what runs in it. */
  closeTerminal(agent: string, terminal: string): void;
  /** One of an agent's shells, live, at a size. */
  connectTerminal(agent: string, terminal: string, size: { cols: number; rows: number }): TerminalLink;
  /** Stop the program running in one of an agent's shells. */
  stopProgram(agent: string, terminal: string): void;
  /** What one of an agent's shells that waits says; null once it no longer waits. */
  terminalWait(agent: string, session: string): Promise<TerminalWait | null>;
  /** The ports an agent's processes listen on, its dev servers among them, in order. Rejects with words. */
  ports(agent: string): Promise<{ ports: Port[]; asleep: boolean }>;
  /** An agent's pages in a browser of this app's own: its ports reached on this machine. */
  browser?: BrowserSource;
  /** The editors on this machine an agent's work opens in. */
  editorsFor?(agent: string): Promise<Editor[] | null>;
  /** Open an agent's work in an editor: its folder, or one of its files by its path in it. The answer says what opened,
   *  in words; rejects with words. */
  openInEditor?(agent: string, editor: string, file?: { path: string }): Promise<string>;
  /** Show one of an agent's files, by its path in its folder, in this computer's own viewer: the file itself where the
   *  agent works here, else a copy its machine sends, of which `arriving` hears how much is here (0 to 1). The answer
   *  is what to say of it, null for nothing to say or once it was ended; rejects with words. */
  viewFile?(agent: string, path: string, arriving: (part: number) => void): Promise<string | null>;
  /** End the copy arriving for `viewFile`. */
  endViewing?(): void;
  /** Show the folder an agent works in, in Finder. */
  showFolder?(agent: string): void;
  /** Show a path on an agent's machine in Finder, where that machine is this one. */
  showPath?(agent: string, path: string): void;
  /** Name an agent: the person's own name for it, which it keeps from then on. Rejects with words. */
  rename(agent: string, name: string): Promise<void>;
  /** End an agent, which the page calls archiving it: its processes stop; its folder, worktree and conversation
   *  stay, until its engine removes it. Rejects with words. */
  end(agent: string): Promise<string | null>;
  /** Run an agent again as its `again` says: start one not started or ended, or restart one in place, its
   *  conversation kept. Rejects with words. */
  runAgain(agent: string): Promise<void>;
  /** Reads the page of an agent's conversation before what is shown, as the person scrolls up. */
  readEarlier?(agent: string): void;
  /** Ask what fills an agent's context: it arrives in its conversation's `context`. */
  askContext?(agent: string): void;
  /** Asks for an agent's MCP servers; they arrive in its conversation's `mcp`. */
  askMcp?(agent: string): void;
  /** Reconnects, turns off or turns on one of an agent's MCP servers: true once done, its conversation's `mcp` then
   *  the fresh list. */
  mcpAct?(agent: string, server: string, act: 'reconnect' | 'enable' | 'disable'): Promise<boolean>;
  /** A side question asked of an agent apart from its conversation, even while it works: the answer in Markdown, or
   *  null when it can't be answered. */
  askAside?(agent: string, text: string): Promise<string | null>;
  /** Asks for what an agent runs in the background; it arrives in its conversation's `tasks`. */
  askTasks?(agent: string): void;
  /** Stops one of an agent's background tasks, by its id. */
  stopTask?(agent: string, id: string): void;
  /** What one of the coding agent's own commands shows, as a panel; null when it can't be said. */
  askPanel?(agent: string, name: PanelName): Promise<Panel | null>;
  /** Reads an ended agent's conversation into the world, without starting it. */
  readLog(agent: string): Promise<void>;
  /** Delete an ended agent for good: its conversation, and its worktree's checkout where it has one. Its folder
   *  stays. */
  deleteForGood(agent: string): Promise<void>;
  /** Change what happens when an agent finishes a turn in its own worktree, or how its work lands. */
  setWorktreeWay(agent: string, patch: Partial<Pick<WorktreeState, 'finish' | 'method'>>): void;
  /** Bring what the worktree's base has that it lacks into it. */
  updateWorktree(agent: string): void;
  /** Land the worktree's branch on its base, as its way says (merged or squashed). */
  landWorktree(agent: string): void;
  /** An agent's files as its Files tab reads them, and saving them where the person chooses. */
  files(agent: string): AgentFiles;
  /** Take a message out of an agent's queue before it goes: the one at `index`, only if it is still `text`. */
  unqueue?(agent: string, index: number, text: string): boolean;
  /** Take a message handed to the turn that runs back, by its id: true when it came out before the agent read it. */
  takeBack?(agent: string, id: string): Promise<boolean>;
  /** Have the turn that runs read a message handed to it now, by its id, rather than at its next step. */
  sendNow?(agent: string, id: string): void;
  /** A new agent with an agent's conversation up to one of its events, in the world once the answer comes: its id,
   *  and the words to put in its reply box when the event was the person's message. Rejects with words. */
  fork?(agent: string, event: number): Promise<{ agent: string; draft: string | null }>;
  /** Take an agent's conversation back to before one of the person's messages, by its event, and its files with it
   *  when `files`: true once it went back. */
  rewind?(agent: string, event: number, files: boolean): Promise<boolean>;
  /** An agent's files and folders whose names hold what was typed, a few at most, for `@` in its reply box. */
  findFiles(agent: string, typed: string): Promise<FileMatch[]>;
  /** Put a file where an agent can read it, for a message to name: the answer is its path. Rejects with words. */
  attach(agent: string, file: File): Promise<string>;
}
