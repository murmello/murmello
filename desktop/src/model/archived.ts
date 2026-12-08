import type { Agent, EndedAgent } from './types.ts';

const DAY = 86_400_000;

/** What an archived agent's worktree holds, as a sentence's end says it. */
const held = { changes: 'changes that aren’t committed', commits: 'commits that haven’t landed' } as const;

/**
 * When an archived agent is removed, said short for a list (`12 d`, `Kept`) and whole for its page and a tip. One
 * that holds work is kept until that work is dealt with; nothing is said of one whose engine removes none.
 */
export function removalWords(agent: EndedAgent, now: number): { short: string; whole: string } | null {
  if (agent.holds) return { short: 'Kept', whole: `Kept while its worktree holds ${held[agent.holds]}` };
  if (agent.removedAt === null) return null;
  const days = Math.ceil((agent.removedAt - now) / DAY);
  if (days <= 0) return { short: 'Today', whole: 'Removed today' };
  return { short: `${days} d`, whole: days === 1 ? 'Removed tomorrow' : `Removed in ${days} days` };
}

/** What archiving does, said where it is asked: with the days an engine keeps an agent, where it says them. */
export function archiveWords(count: number, keptDays: number | undefined): string {
  const one = count === 1;
  const stays = one
    ? 'It stops and moves to Archived, with its folder and its conversation, where it can be started again.'
    : 'They stop and move to Archived, with their folders and their conversations, where each can be started again.';
  if (!keptDays) return stays;
  return `${stays} After ${keptDays} days ${one ? 'it is' : 'each is'} removed, unless its worktree holds work that hasn’t landed.`;
}

/** What deleting archived agents for good takes with them. */
export function deleteWords(agents: EndedAgent[]): { lede: string; warn: string | null } {
  const one = agents.length === 1 ? agents[0] : undefined;
  const losing = agents.filter((agent) => agent.holds === 'changes');
  const warn = !losing.length
    ? null
    : one
      ? 'Its worktree holds changes that aren’t committed. They are deleted with it.'
      : `${losing.length === 1 ? `${losing[0]?.name}’s worktree holds` : `${losing.length} of their worktrees hold`} changes that aren’t committed. They are deleted too.`;
  if (one)
    return {
      lede: one.worktree
        ? 'Its conversation and its worktree’s folder go, and it can’t be started again. Its branch and its commits stay in the repository.'
        : 'Its conversation goes, and it can’t be started again. Its folder stays as it is.',
      warn,
    };
  return {
    lede: 'Their conversations go, and they can’t be started again. A worktree’s folder goes with its agent; its branch and its commits stay in the repository. Any other folder stays as it is.',
    warn,
  };
}

/** What deleting an agent that still runs takes with it: it is stopped first, and nothing of it is kept in Archived. */
export function deleteNowWords(agent: Agent): string {
  return agent.worktree
    ? 'It stops, and its conversation and its worktree’s folder go, with any changes there that aren’t committed. It can’t be started again. Its branch and its commits stay in the repository.'
    : 'It stops and its conversation goes. It can’t be started again. Its folder stays as it is.';
}
