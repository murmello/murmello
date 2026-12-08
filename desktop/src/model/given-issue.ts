import type { Issue, Tracker } from '../../shell/bridge.ts';
import { fenceFor } from './elements.ts';
import { actionName, type IssueAction } from './issue-actions.ts';
import { createStore } from './store.ts';

/**
 * An issue given to an agent: the message that carries it, and the issue while it is dragged from the Issues tab.
 * The message opens with the issue as the agent reads it (its key and title, where it is, its state, its
 * description), then the instructions of the action it was given for. The conversation reads the issue back from
 * what was sent and shows it as a card (`agent/IssueCard.tsx`); the engine has no notion of an issue.
 */

export const TRACKER_NAMES: Record<Tracker, string> = { linear: 'Linear', jira: 'Jira' };

/** An issue as a message carries it. */
export interface GivenIssue {
  key: string;
  title: string;
  url: string;
  tracker: Tracker;
  /** Its state, as its tracker names it: `In Progress`. */
  state: string | null;
  priority: string | null;
  description: string;
}

/** An issue read back from a message sent, with the name of the action it was given for. */
export interface SentIssue extends GivenIssue {
  asked: string | null;
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The message that gives an issue for an action: the issue, then the action's instructions. */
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

// Only at the very start of a message: an issue quoted further down stays the words it is.
const BLOCK =
  /^Issue (\S+): (.*)\nTracker: (Linear|Jira)\nLink: (\S+)\n(?:State: (.*)\n)?(?:Priority: (.*)\n)?(?:Asked: (.*)\n)?Description:(?: none|\n(`{3,})text\n([\s\S]*?)\n\8)(?=\n|$)/;

/** A message's words and the issue it gives, read back from what was sent (`withIssue`). */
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

/** A message that gives an issue, in a line: for a list of messages waiting to be sent. */
export function issueLine(text: string): string | null {
  const { issue } = splitIssue(text);
  return issue ? `${issue.asked ? `${issue.asked}: ` : ''}${issue.key} ${issue.title}` : null;
}

/** What marks a drag as an issue's, so only an issue shows the zones. */
export const ISSUE_DRAG = 'application/x-murmello-issue';

/** An issue as the Issues tab hands it over: what its list said of it, and how its description is read (rejecting
 *  with why, in words, when the tracker didn't give it). */
export interface HandedIssue {
  issue: Issue;
  tracker: Tracker;
  state: string | null;
  description: () => Promise<string>;
}

/** The issue being dragged in this window, while it is: every conversation shows where it can be dropped. */
export const draggedIssue = createStore<HandedIssue | null>(null);

/**
 * Carries an issue from where its drag starts until the drag ends, however it does: dropped, let go of, or its row
 * gone from the page meanwhile. A row taken off the page mid-drag is never told its drag ended, so once the drag is
 * under way the pointer moving freely again says so too.
 */
export function carryIssue(handed: HandedIssue): void {
  const ended = () => {
    window.removeEventListener('dragend', ended, true);
    window.removeEventListener('drop', ended, true);
    window.removeEventListener('dragover', under, true);
    window.removeEventListener('pointermove', ended, true);
    // After this event's own handlers, so the zone it is dropped on is still there to take it.
    window.setTimeout(() => draggedIssue.set((now) => (now === handed ? null : now)), 0);
  };
  const under = () => {
    window.removeEventListener('dragover', under, true);
    window.addEventListener('pointermove', ended, true);
  };
  window.addEventListener('dragend', ended, true);
  window.addEventListener('drop', ended, true);
  window.addEventListener('dragover', under, true);
  // The page is left as it is while the drag starts: one that changes under the pointer then can end the drag.
  window.setTimeout(() => draggedIssue.set(handed), 0);
}

/** What stands where a description couldn't be read: the agent is told to read it, never that there is none. */
const unread = (tracker: Tracker) =>
  `(The description couldn’t be read from ${TRACKER_NAMES[tracker]} when this was sent. Read the issue itself, at its link or with ${TRACKER_NAMES[tracker]}’s tools, before going on.)`;

/** Gives an issue to an agent for an action: its description is read first. Where it can't be read the issue goes all
 *  the same, saying so in the description's place. The answer says whether the description went with it; rejects, with
 *  words, when the message couldn't be sent. */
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

/** Gives an issue (`giveIssue`) and answers what to tell the person: that it was given, with a word when its
 *  description didn't go with it, or that it wasn't and why. */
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
