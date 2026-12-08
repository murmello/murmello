import type { IssueConnections, IssueScope, ShellBridge, Tracker } from '../../shell/bridge.ts';
import { shell } from '../lib/shell.ts';
import { createStore } from './store.ts';

/**
 * The person's issue trackers as the page knows them: which are connected, and what the person chose to see of them.
 * One copy of each for the whole window, so a tracker connected or disconnected in one Issues tab or in Settings shows
 * in every other at once, and the workspace or board chosen of a tracker is let go of with its connection.
 */

/** Where a tracker's issues are asked: the app's shell, or the dev build's made-up Jira. */
export type IssuesSource = Pick<ShellBridge['issues'], 'scopes' | 'list' | 'detail'>;

/** The dev build's made-up Jira (`dev/jira-demo.ts`), loaded in that build alone: the page that ships has none of it. */
export const issuesDemo = createStore<typeof import('../dev/jira-demo.ts') | null>(null);
const demoLoaded: Promise<unknown> = import.meta.env.DEV
  ? import('../dev/jira-demo.ts').then(
      (loaded) => issuesDemo.set(loaded),
      () => undefined,
    )
  : Promise.resolve();

/** Which trackers are connected, as the app's shell says: null until it has answered, `unanswered` where it has no
 *  trackers to ask (no app, or one older than this page). */
export const issueConnections = createStore<IssueConnections | 'unanswered' | null>(null);

/** Asks the shell which trackers are connected; every place that shows them hears the answer. */
export function readIssueConnections(): void {
  const asked = shell()?.issues?.connections();
  if (!asked) {
    issueConnections.set('unanswered');
    return;
  }
  // The dev build's demo is in before the first answer shows, so its Jira never follows a moment of connect forms.
  void Promise.all([asked, demoLoaded]).then(
    ([read]) => issueConnections.set(read),
    () => issueConnections.set((now) => now ?? 'unanswered'),
  );
}

/** The person's choices, kept on this computer: which tracker, its team or board, and the filters. */
export interface IssueChoices {
  tracker: Tracker | null;
  scopes: Partial<Record<Tracker, IssueScope>>;
  mine: boolean;
  current: boolean;
}
const KEPT = 'murmello.issues';
function keptChoices(): IssueChoices {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<IssueChoices>;
    return {
      tracker: kept.tracker ?? null,
      scopes: kept.scopes ?? {},
      mine: kept.mine ?? true,
      current: kept.current ?? true,
    };
  } catch {
    return { tracker: null, scopes: {}, mine: true, current: true };
  }
}
export const issueChoices = createStore<IssueChoices>(keptChoices());

/** Changes the choices, for every Issues tab, and keeps them. */
export function chooseIssues(next: (now: IssueChoices) => IssueChoices): void {
  issueChoices.set(next);
  try {
    localStorage.setItem(KEPT, JSON.stringify(issueChoices.get()));
  } catch {
    // Kept for this window only.
  }
}

/** Lets go of the workspace or board chosen of a tracker, so the person picks one again. */
export const forgetIssueScope = (tracker: Tracker) =>
  chooseIssues((now) => {
    const { [tracker]: _gone, ...scopes } = now.scopes;
    return { ...now, scopes };
  });

/** A tracker was connected or disconnected, and this is what the shell says is connected now. The workspace or board
 *  chosen of it goes with the connection it was chosen under: another account has others. */
export function issueConnectionChanged(tracker: Tracker, now: IssueConnections): void {
  issueConnections.set(now);
  forgetIssueScope(tracker);
}
