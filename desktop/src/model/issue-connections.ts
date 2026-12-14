import type { IssueConnections, IssueScope, ShellBridge, Tracker } from '../../shell/bridge.ts';
import { shell } from '../lib/shell.ts';
import { createStore } from './store.ts';

export type IssuesSource = Pick<ShellBridge['issues'], 'scopes' | 'list' | 'detail'>;

export const issuesDemo = createStore<typeof import('../dev/jira-demo.ts') | null>(null);
const demoLoaded: Promise<unknown> = import.meta.env.DEV
  ? import('../dev/jira-demo.ts').then(
      (loaded) => issuesDemo.set(loaded),
      () => undefined,
    )
  : Promise.resolve();

export const issueConnections = createStore<IssueConnections | 'unanswered' | null>(null);

export function readIssueConnections(): void {
  const asked = shell()?.issues?.connections();
  if (!asked) {
    issueConnections.set('unanswered');
    return;
  }
  void Promise.all([asked, demoLoaded]).then(
    ([read]) => issueConnections.set(read),
    () => issueConnections.set((now) => now ?? 'unanswered'),
  );
}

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

export function chooseIssues(next: (now: IssueChoices) => IssueChoices): void {
  issueChoices.set(next);
  try {
    localStorage.setItem(KEPT, JSON.stringify(issueChoices.get()));
  } catch {}
}

export const forgetIssueScope = (tracker: Tracker) =>
  chooseIssues((now) => {
    const { [tracker]: _gone, ...scopes } = now.scopes;
    return { ...now, scopes };
  });

export function issueConnectionChanged(tracker: Tracker, now: IssueConnections): void {
  issueConnections.set(now);
  forgetIssueScope(tracker);
}
