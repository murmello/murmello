import type { Issue, Tracker } from '../../shell/bridge.ts';
import { fenceFor } from './elements.ts';
import { actionName, type IssueAction } from './issue-actions.ts';
import { createStore } from './store.ts';

export const TRACKER_NAMES: Record<Tracker, string> = { linear: 'Linear', jira: 'Jira' };

export interface GivenIssue {
  key: string;
  title: string;
  url: string;
  tracker: Tracker;
  state: string | null;
  priority: string | null;
  description: string;
}

export interface SentIssue extends GivenIssue {
  asked: string | null;
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim();

export function withIssue(issue: GivenIssue, action: Pick<IssueAction, 'name' | 'prompt'>): string {
  const description = issue.description.trim();
  const fence = fenceFor(description);
  const block = [
    `Issue ${issue.key.replace(/\s+/g, '')}: ${line(issue.title)}`,
    `Tracker: ${TRACKER_NAMES[issue.tracker]}`,
    `Link: ${issue.url.trim()}`,
    ...(issue.state ? [`State: ${line(issue.state)}`] : []),
    ...(issue.priority ? [`Priority: ${line(issue.priority)}`] : []),
    `Asked: ${line(actionName(action))}`,
    ...(description ? ['Description:', `${fence}text`, description, fence] : ['Description: none']),
  ].join('\n');
  return [block, action.prompt.trim()].filter(Boolean).join('\n\n');
}

const BLOCK =
  /^Issue (\S+): (.*)\nTracker: (Linear|Jira)\nLink: (\S+)\n(?:State: (.*)\n)?(?:Priority: (.*)\n)?(?:Asked: (.*)\n)?Description:(?: none|\n(`{3,})text\n([\s\S]*?)\n\8)(?=\n|$)/;

export function splitIssue(text: string): { text: string; issue: SentIssue | null } {
  const found = BLOCK.exec(text);
  if (!found) return { text, issue: null };
  const [all, key = '', title = '', tracker, url = '', state, priority, asked, , description] = found;
  return {
    text: text.slice(all.length).trim(),
    issue: {
      key,
      title,
      url,
      tracker: tracker === 'Jira' ? 'jira' : 'linear',
      state: state ?? null,
      priority: priority ?? null,
      asked: asked ?? null,
      description: description ?? '',
    },
  };
}

export function issueLine(text: string): string | null {
  const { issue } = splitIssue(text);
  return issue ? `${issue.asked ? `${issue.asked}: ` : ''}${issue.key} ${issue.title}` : null;
}

export const ISSUE_DRAG = 'application/x-murmello-issue';

export interface HandedIssue {
  issue: Issue;
  tracker: Tracker;
  state: string | null;
  description: () => Promise<string>;
}

export const draggedIssue = createStore<HandedIssue | null>(null);

export function carryIssue(handed: HandedIssue): void {
  const ended = () => {
    window.removeEventListener('dragend', ended, true);
    window.removeEventListener('drop', ended, true);
    window.removeEventListener('dragover', under, true);
    window.removeEventListener('pointermove', ended, true);
    window.setTimeout(() => draggedIssue.set((now) => (now === handed ? null : now)), 0);
  };
  const under = () => {
    window.removeEventListener('dragover', under, true);
    window.addEventListener('pointermove', ended, true);
  };
  window.addEventListener('dragend', ended, true);
  window.addEventListener('drop', ended, true);
  window.addEventListener('dragover', under, true);
  window.setTimeout(() => draggedIssue.set(handed), 0);
}

const unread = (tracker: Tracker) =>
  `(The description couldn’t be read from ${TRACKER_NAMES[tracker]} when this was sent. Read the issue itself, at its link or with ${TRACKER_NAMES[tracker]}’s tools, before going on.)`;

export async function giveIssue(
  send: (text: string) => void,
  handed: HandedIssue,
  action: Pick<IssueAction, 'name' | 'prompt'>,
): Promise<{ described: boolean }> {
  const read = await handed.description().then(
    (text) => text,
    () => null,
  );
  const description = read ?? unread(handed.tracker);
  const { issue } = handed;
  send(
    withIssue(
      {
        key: issue.key,
        title: issue.title,
        url: issue.url,
        tracker: handed.tracker,
        state: handed.state,
        priority: issue.priority,
        description,
      },
      action,
    ),
  );
  return { described: read !== null };
}

export async function giveIssueSaying(
  send: (text: string) => void,
  to: string,
  handed: HandedIssue,
  action: Pick<IssueAction, 'name' | 'prompt'>,
): Promise<string> {
  const { key } = handed.issue;
  try {
    const { described } = await giveIssue(send, handed, action);
    const given = `${key} given to ${to}: ${actionName(action)}`;
    return described ? given : `${given}. Its description couldn’t be read, and ${to} was told to read it.`;
  } catch (error) {
    return `${key} wasn’t given to ${to}. ${error instanceof Error ? error.message : 'Try again in a moment.'}`;
  }
}
