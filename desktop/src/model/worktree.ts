import type { WorktreeState } from './types.ts';

export type Finish = WorktreeState['finish'];

/** What can happen when an agent in a worktree of its own finishes a turn with its work committed. */
export const finishes: { id: Finish; name: string; note: string }[] = [
  { id: 'ask', name: 'Ask me', note: 'You’re told its commits are ready, and land them from its page' },
  { id: 'turn', name: 'Land it', note: 'Each turn’s committed work lands as the turn ends' },
  { id: 'keep', name: 'Keep it apart', note: 'It stays on its branch until you land or push it' },
];

export const isFinish = (value: unknown): value is Finish => finishes.some((each) => each.id === value);

export type Method = WorktreeState['method'];

/** How an agent's committed work lands on its base: each commit kept, or squashed into one. */
export const methods: { id: Method; name: string; note: string }[] = [
  {
    id: 'merge',
    name: 'Merged',
    note: 'Keeps each of the agent’s commits. Fast-forwards when your branch hasn’t moved.',
  },
  { id: 'squash', name: 'Squashed', note: 'Lands the agent’s work as one commit on your branch.' },
];

export const isMethod = (value: unknown): value is Method => methods.some((each) => each.id === value);

/** Whether an agent's worktree can land on its base: it has commits its base lacks, all its work committed, and no
 *  conflicts. agentd refuses a landing otherwise (`worktree_dirty`). */
export const landable = (worktree: WorktreeState) =>
  worktree.ahead > 0 && worktree.changed === 0 && worktree.conflicts.length === 0;
