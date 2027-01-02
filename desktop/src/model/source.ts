import type { Editor } from '../../shell/bridge.ts';
import type { ComputerSource } from './computer.ts';
import type { CountsSource } from './counts.ts';
import type { AgentFiles } from './files.ts';
import type { LeadSource } from './leads.ts';
import type { ProfileSource } from './profiles.ts';
import type { RepositorySource } from './repositories.ts';
import type { SandboxSource } from './sandbox.ts';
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
  World,
} from './types.ts';
import type { BrowserSource, Port } from './web.ts';

export interface TerminalLink {
  send(text: string): void;
  resize(cols: number, rows: number): void;
  onOpen(listener: () => void): () => void;
  onOutput(listener: (bytes: Uint8Array) => void): () => void;
  onClose(listener: (why: string, lost: boolean) => void): () => void;
  close(): void;
}

export interface TerminalWait {
  title: string | null;
  says: string | null;
  kind: 'permission' | 'question' | 'auth' | null;
}

export type BranchOutcome = 'done' | 'nothing' | 'refused';
export type WorktreeOutcome = BranchOutcome | 'conflicts';

export interface ProgramsFound {
  missing: string[];
  environment: string | null;
}

export interface Source {
  world: Store<World>;
  folders(typed: string, machine: string): Promise<{ folders: FoundFolder[]; indexing: boolean }>;
  repository(folder: string): Promise<string | null>;
  thumbnail?(agent: string, path: string): Promise<string | null>;
  branches(folder: string): Promise<{ current: string | null; branches: string[] }>;
  createAgent(spec: NewAgent): Promise<string>;
  programs(names: string[], machine: string): Promise<ProgramsFound | null>;
  profiles: ProfileSource;
  computer: ComputerSource;
  repositories: RepositorySource;
  sandbox: SandboxSource;
  leads: LeadSource;
  counts: CountsSource;
  openWorkspaceAgent(command: string[]): Promise<void>;
  send(agent: string, text: string): void;
  answer(agent: string, ask: string, answer: Answer): void;
  choose(agent: string, ask: string, option: string): void;
  stop(agent: string): void;
  setAgent(
    agent: string,
    patch: Partial<Pick<Agent, 'model' | 'mode' | 'base'>> & { effort?: string; fast?: boolean },
  ): void;
  setRuntimeUpdate(runtime: string, auto: boolean): Promise<void>;
  checkRuntimeUpdate(runtime: string): Promise<void>;
  switchBranch(agent: string, branch: string): Promise<BranchOutcome>;
  createBranch(agent: string, name: string, from: string): Promise<BranchOutcome>;
  renameBranch(agent: string, branch: string, name: string): Promise<BranchOutcome>;
  deleteBranch(agent: string, branch: string): Promise<BranchOutcome>;
  mergeBranch(agent: string, from: string): Promise<BranchOutcome>;
  rebaseOnto(agent: string, onto: string): Promise<BranchOutcome>;
  fetchGit(agent: string): void;
  pullGit(agent: string): void;
  pushGit(agent: string): void;
  worktrees(agent: string): Promise<GitWorktree[] | null>;
  addWorktree(agent: string, branch: string, from: string): Promise<GitWorktree[] | null>;
  removeWorktree(agent: string, path: string, uncommitted?: UncommittedWork): Promise<GitWorktree[] | null>;
  worktreeSize(agent: string, path: string): Promise<number | null>;
  pullRequestsReady(agent: string): Promise<'ready' | 'missing' | 'signed-out' | null>;
  openPullRequest(
    agent: string,
    request: { head: string; base: string; title: string; body: string; draft: boolean },
  ): Promise<{ url: string; existed: boolean }>;
  pullRequest(agent: string, number?: number): Promise<PullRequestShown | { gh: 'missing' | 'signed-out' }>;
  mergePullRequest(agent: string, number: number, method: 'merge' | 'squash' | 'rebase'): Promise<PullRequestShown>;
  undraftPullRequest(agent: string, number: number): Promise<PullRequestShown>;
  commit(agent: string, message: string): void;
  discard(agent: string, path: string): Promise<boolean>;
  revertPart(agent: string, path: string, hunk: number): void;
  showChanges(agent: string, shown: ChangesShown): void;
  refreshChanges(agent: string): Promise<void>;
  newTerminal(agent: string): string | null;
  closeTerminal(agent: string, terminal: string): void;
  connectTerminal(agent: string, terminal: string, size: { cols: number; rows: number }): TerminalLink;
  stopProgram(agent: string, terminal: string): void;
  terminalWait(agent: string, session: string): Promise<TerminalWait | null>;
  ports(agent: string): Promise<{ ports: Port[]; asleep: boolean }>;
  browser?: BrowserSource;
  editorsFor?(agent: string): Promise<Editor[] | null>;
  openInEditor?(agent: string, editor: string, file?: { path: string }): Promise<string>;
  viewFile?(agent: string, path: string, arriving: (part: number) => void): Promise<string | null>;
  endViewing?(): void;
  showFolder?(agent: string): void;
  showPath?(agent: string, path: string): void;
  rename(agent: string, name: string): Promise<void>;
  branchShared(agent: string): Promise<string>;
  end(agent: string): Promise<string | null>;
  runAgain(agent: string): Promise<void>;
  readEarlier?(agent: string): void;
  askContext?(agent: string): void;
  askMcp?(agent: string): void;
  mcpAct?(agent: string, server: string, act: 'reconnect' | 'enable' | 'disable'): Promise<boolean>;
  askAside?(agent: string, text: string): Promise<string | null>;
  askTasks?(agent: string): void;
  stopTask?(agent: string, id: string): void;
  askPanel?(agent: string, name: PanelName): Promise<Panel | null>;
  readLog(agent: string): Promise<void>;
  deleteForGood(agent: string): Promise<void>;
  updateWorktree(agent: string): Promise<WorktreeOutcome>;
  landWorktree(agent: string): Promise<WorktreeOutcome>;
  files(agent: string): AgentFiles;
  unqueue?(agent: string, index: number, text: string): boolean;
  takeBack?(agent: string, id: string): Promise<boolean>;
  sendNow?(agent: string, id: string): void;
  fork?(agent: string, event: number): Promise<{ agent: string; draft: string | null }>;
  rewind?(agent: string, event: number, files: boolean): Promise<boolean>;
  findFiles(agent: string, typed: string): Promise<FileMatch[]>;
  attach(agent: string, file: File): Promise<string>;
}
