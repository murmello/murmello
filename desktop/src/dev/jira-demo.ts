/**
 * A made-up Jira, in the dev build only (`npm run dev`): while no Jira is connected, the Issues tab lists it as Jira, so
 * Jira's look can be seen without an account: its boards (Scrum and Kanban), each board's own columns, the active
 * sprint, priorities and assignees, and a description to open. Everything in it is invented; its addresses are on
 * example.com.
 */
import type { IssueConnections, IssueScope, IssueStateKind, ShellBridge } from '../../shell/bridge.ts';

type Issues = Pick<ShellBridge['issues'], 'scopes' | 'list' | 'detail'>;

const ME = 'Sam Rivera';
const SITE = 'https://jira.example.com';

/** The made-up account the demo is connected as. */
const demoAccount: NonNullable<IssueConnections['jira']> = { site: SITE, email: 'sam@example.com', name: ME };

/** The trackers connected, with the demo as Jira where none is, in the dev build. */
export const withJiraDemo = (connections: IssueConnections): IssueConnections =>
  import.meta.env.DEV && !connections.jira ? { ...connections, jira: demoAccount } : connections;

/** Whether the Jira connected is the demo: known by its site, on example.com, where no real Jira is. */
export const isJiraDemo = (connections: IssueConnections): boolean => connections.jira?.site === SITE;

interface Board extends IssueScope {
  columns: { name: string; kind: IssueStateKind }[];
  sprint: string | null;
}

const boards: Board[] = [
  {
    id: '12',
    name: 'Web app',
    note: 'WEB · Scrum',
    sprints: true,
    sprint: 'WEB Sprint 14',
    columns: [
      { name: 'To Do', kind: 'todo' },
      { name: 'In Progress', kind: 'doing' },
      { name: 'In Review', kind: 'review' },
      { name: 'Done', kind: 'done' },
    ],
  },
  {
    id: '31',
    name: 'Platform',
    note: 'PLAT · Scrum',
    sprints: true,
    sprint: 'PLAT Sprint 8',
    columns: [
      { name: 'To Do', kind: 'todo' },
      { name: 'In Progress', kind: 'doing' },
      { name: 'Code Review', kind: 'review' },
      { name: 'QA', kind: 'review' },
      { name: 'Done', kind: 'done' },
    ],
  },
  {
    id: '27',
    name: 'Mobile',
    note: 'MOB · Kanban',
    sprints: false,
    sprint: null,
    columns: [
      { name: 'Backlog', kind: 'backlog' },
      { name: 'Selected for Development', kind: 'todo' },
      { name: 'In Progress', kind: 'doing' },
      { name: 'Done', kind: 'done' },
    ],
  },
];

/** An issue: its board, its column there (by name), whether it is in the board's active sprint, and how many days ago
 *  it last changed. */
type Made = [
  key: string,
  board: string,
  column: string,
  title: string,
  assignee: string | null,
  priority: string,
  sprint: boolean,
  days: number,
  description: string,
];

const made: Made[] = [
  [
    'WEB-142',
    '12',
    'To Do',
    'Remember the last workspace picked after a reload',
    ME,
    'High',
    true,
    1,
    'The picker forgets its choice when the window reloads, so people pick it again every morning. Keep the last one on this computer and show it first.',
  ],
  [
    'WEB-139',
    '12',
    'To Do',
    'Empty state for a search with no results',
    'Maya Chen',
    'Medium',
    true,
    2,
    'Searching for something that matches nothing shows a blank list. Say that nothing matched, and offer to clear the search.',
  ],
  [
    'WEB-151',
    '12',
    'To Do',
    'Keyboard shortcut to focus the search field',
    null,
    'Low',
    false,
    6,
    'Press / anywhere in the list to put the cursor in the search field, as most trackers do.',
  ],
  [
    'WEB-128',
    '12',
    'In Progress',
    'Sign-in page jumps when the error message appears',
    ME,
    'Highest',
    true,
    0,
    'A wrong password shows its message above the form and pushes the button down under the pointer. Reserve the space, or show the message under the field.\n\nSteps: open the sign-in page, enter a wrong password, press Sign in.',
  ],
  [
    'WEB-133',
    '12',
    'In Progress',
    'Move date formatting to one helper',
    'Diego Alvarez',
    'Medium',
    true,
    1,
    'Dates are formatted in four places with three different styles. Use one helper, with relative times under a week.',
  ],
  [
    'WEB-121',
    '12',
    'In Review',
    'Settings page loads every section at once',
    'Priya Nair',
    'High',
    true,
    1,
    'Opening Settings asks for billing, members and integrations before anything shows. Load each section when it scrolls into view.',
  ],
  [
    'WEB-117',
    '12',
    'In Review',
    'Dark mode: borders too faint on cards',
    ME,
    'Low',
    true,
    3,
    'Card borders are almost invisible on the dark background. Raise their contrast to the same level as the inputs.',
  ],
  [
    'WEB-109',
    '12',
    'Done',
    'Export the table as CSV',
    'Maya Chen',
    'Medium',
    true,
    4,
    'A button above the table that downloads what it shows, with the filters applied.',
  ],
  [
    'WEB-104',
    '12',
    'Done',
    'Fix the double toast after saving',
    ME,
    'Low',
    true,
    9,
    'Saving a form shows "Saved" twice: once from the form and once from the page.',
  ],
  [
    'PLAT-88',
    '31',
    'To Do',
    'Rotate the signing keys every 90 days',
    'Tom Becker',
    'High',
    true,
    2,
    'The keys used to sign session tokens never change. Add a second key, sign with the new one, accept both for a day, then drop the old one.',
  ],
  [
    'PLAT-91',
    '31',
    'To Do',
    'Retry failed webhook deliveries with backoff',
    ME,
    'Medium',
    true,
    3,
    'A delivery that fails is dropped. Retry five times over an hour, then mark it failed where the customer can see it.',
  ],
  [
    'PLAT-95',
    '31',
    'To Do',
    'Document the rate limits',
    null,
    'Lowest',
    false,
    12,
    'The limits exist but are written down nowhere. Add them to the API reference, per endpoint.',
  ],
  [
    'PLAT-84',
    '31',
    'In Progress',
    'Move the job queue off the main database',
    ME,
    'Highest',
    true,
    0,
    'Jobs and app data share one database, and a burst of jobs slows every page. Move the queue to its own instance.\n\nThe migration must not lose jobs in flight: drain, switch, then resume.',
  ],
  [
    'PLAT-86',
    '31',
    'Code Review',
    'Structured logs for the API',
    'Priya Nair',
    'Medium',
    true,
    1,
    'Log one line of JSON per request: route, status, duration and request id.',
  ],
  [
    'PLAT-79',
    '31',
    'QA',
    'Health check that tests the database too',
    'Tom Becker',
    'High',
    true,
    2,
    'The health check answers OK while the database is unreachable. Make it run a trivial query, with a short timeout.',
  ],
  [
    'PLAT-73',
    '31',
    'Done',
    'Upgrade the runtime to the current release',
    ME,
    'Medium',
    true,
    6,
    'Upgrade, run the full suite, and watch error rates for a day.',
  ],
  [
    'MOB-57',
    '27',
    'Backlog',
    'Offline mode for the issue list',
    null,
    'Medium',
    false,
    20,
    'Show the last list fetched when there is no connection, with a note saying when it was fetched.',
  ],
  [
    'MOB-61',
    '27',
    'Backlog',
    'Haptic feedback on pull to refresh',
    'Diego Alvarez',
    'Lowest',
    false,
    15,
    'A light tap when the refresh starts.',
  ],
  [
    'MOB-52',
    '27',
    'Selected for Development',
    'Push notification when an issue is assigned to you',
    ME,
    'High',
    false,
    3,
    'Notify within a minute of the assignment, and open the issue when the notification is tapped.',
  ],
  [
    'MOB-49',
    '27',
    'Selected for Development',
    'Larger tap targets in the filter bar',
    'Maya Chen',
    'Medium',
    false,
    5,
    'The filter chips are 28 points tall. Make them at least 44.',
  ],
  [
    'MOB-45',
    '27',
    'In Progress',
    'Crash when rotating during image upload',
    ME,
    'Highest',
    false,
    0,
    'Rotating the phone while an image uploads crashes the app on older devices. The upload view is rebuilt and loses its task.',
  ],
  [
    'MOB-40',
    '27',
    'Done',
    'Sign in with a passkey',
    'Priya Nair',
    'High',
    false,
    8,
    'Offer passkeys on the sign-in screen where the device supports them.',
  ],
];

const issues = made.map(([key, board, column, title, assignee, priority, sprint, days, description]) => ({
  key,
  board,
  column,
  title,
  assignee,
  priority,
  sprint,
  updated: new Date(Date.now() - days * 86_400_000).toISOString(),
  description,
}));

/** The demo's answers, as the shell's would be for a Jira site. */
export const jiraDemo: Issues = {
  scopes: async (_tracker, text) => {
    const words = text.trim().toLowerCase();
    return {
      done: {
        scopes: boards
          .filter((board) => !words || `${board.name} ${board.note}`.toLowerCase().includes(words))
          .map(({ id, name, note, sprints }) => ({
            id,
            name,
            ...(note ? { note } : {}),
            ...(sprints ? { sprints } : {}),
          })),
        more: false,
      },
    };
  },
  list: async (query) => {
    const board = boards.find((each) => each.id === query.scope);
    if (!board) return { failed: 'issues_not_found' };
    const words = query.text.trim().toLowerCase();
    const current = query.current && board.sprint !== null;
    const shown = issues.filter(
      (issue) =>
        issue.board === board.id &&
        (!query.mine || issue.assignee === ME) &&
        (!current || issue.sprint) &&
        (!words || `${issue.key} ${issue.title}`.toLowerCase().includes(words)),
    );
    return {
      done: {
        groups: board.columns.map((column, index) => ({
          id: `column-${index}`,
          name: column.name,
          kind: column.kind,
          issues: shown
            .filter((issue) => issue.column === column.name)
            .map((issue) => ({
              id: issue.key,
              key: issue.key,
              title: issue.title,
              url: `${SITE}/browse/${issue.key}`,
              assignee: issue.assignee,
              priority: issue.priority,
              updated: issue.updated,
            })),
        })),
        period: current ? board.sprint : null,
        more: false,
      },
    };
  },
  detail: async (_tracker, id) => {
    const issue = issues.find((each) => each.key === id);
    return issue ? { done: { description: issue.description } } : { failed: 'issues_not_found' };
  },
};
