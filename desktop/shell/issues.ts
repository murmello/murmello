import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { safeStorage } from 'electron';
import type {
  Issue,
  IssueConnections,
  IssueDetail,
  IssueList,
  IssueQuery,
  IssueScopes,
  IssueStateKind,
  Outcome,
  Tracker,
} from './bridge.ts';
import type { ToolServer } from './engine.ts';

/**
 * The person's issue trackers, Linear and Jira, reached from this computer with the keys they gave: a Linear API key,
 * and for Jira their site, their account's email and an API token. The keys are kept in a file of the app's, encrypted
 * by the system (`safeStorage`, the login keychain on a Mac), and never reach the page: it asks for lists and gets
 * lists. They leave the shell for one place, this computer's engine, which gives its agents the trackers' own tools
 * (`toolServers`). Each tracker's own words for states and scopes are mapped to a few the page shows alike.
 */

/** The trackers' own MCP servers, which take the same keys. */
const LINEAR_TOOLS = 'https://mcp.linear.app/mcp';
const ATLASSIAN_TOOLS = 'https://mcp.atlassian.com/v1/mcp';

type Kept = {
  linear?: { key: string; name: string };
  jira?: { site: string; email: string; token: string; name: string };
};

/** How long a tracker may take to answer. */
const WITHIN = 20_000;
/** The most one answer lists: Linear's teams, Jira's boards (the most Jira gives at once), either's issues. */
const TEAMS = 250;
const BOARDS = 50;
const ISSUES = 200;

export class Issues {
  private kept: Kept;

  constructor(private readonly file: string) {
    this.kept = this.load();
  }

  private load(): Kept {
    if (!existsSync(this.file) || !safeStorage.isEncryptionAvailable()) return {};
    try {
      const sealed = Buffer.from(readFileSync(this.file, 'utf8'), 'base64');
      return JSON.parse(safeStorage.decryptString(sealed)) as Kept;
    } catch {
      return {};
    }
  }

  /** Seals the keys to their file, and only then keeps them here: where they can't be sealed or written, the trackers
   *  connected stay as they were, in the file and in this run alike. */
  private keep(next: Kept): void {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('issues_unsealed');
    writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(next)).toString('base64'), { mode: 0o600 });
    this.kept = next;
  }

  connections(): IssueConnections {
    const { linear, jira } = this.kept;
    return {
      linear: linear ? { name: linear.name } : null,
      jira: jira ? { site: jira.site, email: jira.email, name: jira.name } : null,
    };
  }

  /**
   * The connected trackers' own tool servers, each with the key kept here, for the agents on this computer: an agent
   * given an issue can then read its comments and what it links to, and write back to it. Linear's takes the API key
   * as a bearer token. Atlassian's takes the email and API token as basic credentials, where the site's admin has
   * allowed API tokens for it; where not, it refuses them and the agent has the issue's text alone.
   */
  toolServers(): ToolServer[] {
    const { linear, jira } = this.kept;
    const servers: ToolServer[] = [];
    if (linear) servers.push({ name: 'linear', url: LINEAR_TOOLS, headers: { Authorization: `Bearer ${linear.key}` } });
    if (jira) {
      const basic = Buffer.from(`${jira.email}:${jira.token}`).toString('base64');
      servers.push({ name: 'atlassian', url: ATLASSIAN_TOOLS, headers: { Authorization: `Basic ${basic}` } });
    }
    return servers;
  }

  /** Keeps a tracker's keys once they are shown to work: the account they sign in as is asked first. */
  async connect(tracker: Tracker, fields: Record<string, string>): Promise<Outcome<IssueConnections>> {
    try {
      if (tracker === 'linear') {
        const key = (fields.key ?? '').trim();
        if (!key) return { failed: 'issues_fields_missing' };
        const said = await linear<{ viewer: { name: string } }>(key, '{ viewer { name } }');
        this.keep({ ...this.kept, linear: { key, name: said.viewer.name } });
      } else {
        const site = siteOf(fields.site ?? '');
        const email = (fields.email ?? '').trim();
        const token = (fields.token ?? '').trim();
        if (!site || !email || !token) return { failed: 'issues_fields_missing' };
        const me = await jira<{ displayName: string }>({ site, email, token }, '/rest/api/3/myself');
        this.keep({ ...this.kept, jira: { site, email, token, name: me.displayName } });
      }
      return { done: this.connections() };
    } catch (error) {
      return { failed: codeOf(error) };
    }
  }

  disconnect(tracker: Tracker): IssueConnections {
    const { [tracker]: _gone, ...rest } = this.kept;
    try {
      this.keep(rest);
    } catch {
      // Its keys leave this run even where the file couldn't be written again.
      this.kept = rest;
    }
    return this.connections();
  }

  /** What a list can be of: Linear's teams, Jira's boards, those whose name holds `text`. Linear's are narrowed here,
   *  among the first it gave; Jira's by Jira, among all of them. */
  async scopes(tracker: Tracker, text: string): Promise<Outcome<IssueScopes>> {
    try {
      const words = text.trim().toLowerCase();
      if (tracker === 'linear') {
        const key = this.kept.linear?.key;
        if (!key) return { failed: 'issues_not_connected' };
        const { teams, more } = await linearTeams(key);
        return {
          done: {
            scopes: teams
              .filter((team) => !words || `${team.name} ${team.key}`.toLowerCase().includes(words))
              .map((team) => ({ id: team.id, name: team.name, note: team.key })),
            more,
          },
        };
      }
      const account = this.kept.jira;
      if (!account) return { failed: 'issues_not_connected' };
      const query = new URLSearchParams({ maxResults: String(BOARDS), ...(words ? { name: text.trim() } : {}) });
      const said = await jira<{
        isLast?: boolean;
        values: { id: number; name: string; type: string; location?: { displayName?: string; projectKey?: string } }[];
      }>(account, `/rest/agile/1.0/board?${query}`);
      return {
        done: {
          scopes: said.values.map((board) => ({
            id: String(board.id),
            name: board.name,
            note: [
              board.location?.projectKey,
              board.type === 'scrum' ? 'Scrum' : board.type === 'kanban' ? 'Kanban' : '',
            ]
              .filter(Boolean)
              .join(' · '),
            sprints: board.type === 'scrum',
          })),
          // Where Jira doesn't say whether these are the last, a full answer is taken to have more after it.
          more: said.isLast === undefined ? said.values.length >= BOARDS : !said.isLast,
        },
      };
    } catch (error) {
      return { failed: codeOf(error) };
    }
  }

  async list(query: IssueQuery): Promise<Outcome<IssueList>> {
    try {
      return { done: query.tracker === 'linear' ? await this.linearList(query) : await this.jiraList(query) };
    } catch (error) {
      const code = codeOf(error);
      // Jira answers a board that is gone with a 404. Linear's answer for a team that is gone is not one this can
      // tell from any other failure, so its teams are asked: a team that isn't among all of them is gone.
      if (code === 'issues_failed' && query.tracker === 'linear' && (await this.linearTeamGone(query.scope)))
        return { failed: 'issues_not_found' };
      return { failed: code };
    }
  }

  /** Whether Linear has no team of this id among all of its teams. False where that can't be known: no key, no
   *  answer, or more teams than one answer lists. */
  private async linearTeamGone(team: string): Promise<boolean> {
    const key = this.kept.linear?.key;
    if (!key) return false;
    try {
      const { teams, more } = await linearTeams(key);
      return !more && !teams.some((each) => each.id === team);
    } catch {
      return false;
    }
  }

  async detail(tracker: Tracker, id: string): Promise<Outcome<IssueDetail>> {
    try {
      if (tracker === 'linear') {
        const key = this.kept.linear?.key;
        if (!key) return { failed: 'issues_not_connected' };
        const said = await linear<{ issue: { description: string | null } }>(
          key,
          'query($id: String!) { issue(id: $id) { description } }',
          { id },
        );
        return { done: { description: said.issue.description ?? '' } };
      }
      const account = this.kept.jira;
      if (!account) return { failed: 'issues_not_connected' };
      const said = await jira<{ fields: { description: unknown } }>(
        account,
        `/rest/api/3/issue/${encodeURIComponent(id)}?fields=description`,
      );
      return { done: { description: plainOf(said.fields.description).trim() } };
    } catch (error) {
      return { failed: codeOf(error) };
    }
  }

  private async linearList(query: IssueQuery): Promise<IssueList> {
    const key = this.kept.linear?.key;
    if (!key) throw new Error('issues_not_connected');
    const filter: Record<string, unknown> = { team: { id: { eq: query.scope } } };
    if (query.mine) filter.assignee = { isMe: { eq: true } };
    if (query.current) filter.cycle = { isActive: { eq: true } };
    if (query.text.trim()) filter.title = { containsIgnoreCase: query.text.trim() };
    // Done and canceled ones only from the last two weeks, or the list is mostly history.
    filter.or = [{ completedAt: { null: true }, canceledAt: { null: true } }, { updatedAt: { gt: '-P14D' } }];
    const said = await linear<{
      team: {
        states: { nodes: { id: string; name: string; type: string; position: number }[] };
        activeCycle: { name: string | null; number: number } | null;
      };
      issues: {
        nodes: {
          id: string;
          identifier: string;
          title: string;
          url: string;
          priorityLabel: string | null;
          updatedAt: string;
          state: { id: string };
          assignee: { displayName: string } | null;
        }[];
        pageInfo: { hasNextPage: boolean };
      };
    }>(
      key,
      `query($team: String!, $filter: IssueFilter) {
        team(id: $team) { states { nodes { id name type position } } activeCycle { name number } }
        issues(first: ${ISSUES}, filter: $filter, orderBy: updatedAt) {
          nodes { id identifier title url priorityLabel updatedAt state { id } assignee { displayName } }
          pageInfo { hasNextPage }
        }
      }`,
      { team: query.scope, filter },
    );
    const order = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'];
    const states = [...said.team.states.nodes].sort(
      (a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.position - b.position,
    );
    const groups = states.map((state) => ({
      id: state.id,
      name: state.name,
      kind: linearKind(state.type, state.name),
      issues: [] as Issue[],
    }));
    for (const issue of said.issues.nodes) {
      groups
        .find((group) => group.id === issue.state.id)
        ?.issues.push({
          id: issue.id,
          key: issue.identifier,
          title: issue.title,
          url: issue.url,
          assignee: issue.assignee?.displayName ?? null,
          priority: issue.priorityLabel && issue.priorityLabel !== 'No priority' ? issue.priorityLabel : null,
          updated: issue.updatedAt,
        });
    }
    const cycle = said.team.activeCycle;
    return {
      groups,
      period: cycle ? cycle.name || `Cycle ${cycle.number}` : null,
      more: said.issues.pageInfo.hasNextPage,
    };
  }

  private async jiraList(query: IssueQuery): Promise<IssueList> {
    const account = this.kept.jira;
    if (!account) throw new Error('issues_not_connected');
    const board = encodeURIComponent(query.scope);
    const [config, sprint] = await Promise.all([
      jira<{ columnConfig: { columns: { name: string; statuses: { id: string }[] }[] } }>(
        account,
        `/rest/agile/1.0/board/${board}/configuration`,
      ),
      // A Kanban board has no sprints and refuses the question.
      jira<{ values: { id: number; name: string }[] }>(
        account,
        `/rest/agile/1.0/board/${board}/sprint?state=active`,
      ).catch(() => null),
    ]);
    const clauses: string[] = [];
    if (query.mine) clauses.push('assignee = currentUser()');
    if (query.current && sprint?.values.length) clauses.push('sprint in openSprints()');
    if (query.text.trim()) clauses.push(`text ~ "${query.text.trim().replace(/["\\]/g, '\\$&')}*"`);
    // Done ones only from the last two weeks, or a Kanban board's list is mostly history.
    clauses.push('(statusCategory != Done OR updated >= -14d)');
    const params = new URLSearchParams({
      jql: `${clauses.join(' AND ')} ORDER BY updated DESC`,
      fields: 'summary,status,assignee,priority,updated',
      maxResults: String(ISSUES),
    });
    const said = await jira<{
      total?: number;
      issues: {
        id: string;
        key: string;
        fields: {
          summary: string;
          updated: string;
          status: { id: string; name: string; statusCategory: { key: string } };
          assignee: { displayName: string } | null;
          priority: { name: string } | null;
        };
      }[];
    }>(account, `/rest/agile/1.0/board/${board}/issue?${params}`);
    const columns = config.columnConfig.columns.map((column, index) => ({
      id: `column-${index}`,
      name: column.name,
      statuses: column.statuses.map((status) => status.id),
      kind: 'other' as IssueStateKind,
      issues: [] as Issue[],
    }));
    const other = {
      id: 'other',
      name: 'Not on the board',
      statuses: [] as string[],
      kind: 'other' as IssueStateKind,
      issues: [] as Issue[],
    };
    for (const issue of said.issues) {
      const status = issue.fields.status;
      const column = columns.find((each) => each.statuses.includes(status.id)) ?? other;
      // A column's kind is its issues' kind: what the tracker calls the category of their states.
      if (column.kind === 'other') column.kind = jiraKind(status.statusCategory.key, column.name);
      column.issues.push({
        id: issue.id,
        key: issue.key,
        title: issue.fields.summary,
        url: `${account.site}/browse/${issue.key}`,
        assignee: issue.fields.assignee?.displayName ?? null,
        priority: issue.fields.priority?.name ?? null,
        updated: issue.fields.updated,
      });
    }
    const groups = [...columns, ...(other.issues.length ? [other] : [])].map(({ id, name, kind, issues }) => ({
      id,
      name,
      kind: kind === 'other' ? jiraKind('', name) : kind,
      issues,
    }));
    return {
      groups,
      period: query.current ? (sprint?.values[0]?.name ?? null) : null,
      // Jira may give fewer at once than asked for; its count of all that match says whether these are all.
      more: said.total === undefined ? said.issues.length >= ISSUES : said.total > said.issues.length,
    };
  }
}

/** A Jira site as its address: `acme`, `acme.atlassian.net` or a whole address all become `https://acme.atlassian.net`. */
function siteOf(written: string): string | null {
  const text = written.trim().replace(/\/+$/, '');
  if (!text) return null;
  const bare = text.replace(/^https?:\/\//, '');
  const host = bare.includes('.') ? bare.split('/')[0] : `${bare}.atlassian.net`;
  return host && /^[A-Za-z0-9.-]+$/.test(host) ? `https://${host}` : null;
}

function linearKind(type: string, name: string): IssueStateKind {
  if (type === 'triage' || type === 'backlog') return 'backlog';
  if (type === 'unstarted') return 'todo';
  if (type === 'started') return /review/i.test(name) ? 'review' : 'doing';
  if (type === 'completed' || type === 'canceled') return 'done';
  return 'other';
}

function jiraKind(category: string, name: string): IssueStateKind {
  if (category === 'done' || /done|closed|resolved/i.test(name)) return 'done';
  if (/review|qa|test/i.test(name)) return 'review';
  if (category === 'indeterminate' || /progress|doing/i.test(name)) return 'doing';
  if (/backlog/i.test(name)) return 'backlog';
  return 'todo';
}

/** A Jira description (Atlassian's document format) as plain text: its words, a line between its blocks. */
function plainOf(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const { type, text, content } = node as { type?: string; text?: string; content?: unknown[] };
  if (type === 'text') return text ?? '';
  if (type === 'hardBreak') return '\n';
  const inner = (content ?? []).map(plainOf).join('');
  return ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(type ?? '') ? `${inner}\n` : inner;
}

/** A failure's code for the page: the tracker refusing the keys, not answering, or anything else. */
function codeOf(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return message.startsWith('issues_') ? message : 'issues_failed';
}

async function ask<T>(url: string, init: RequestInit): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(url, { ...init, signal: AbortSignal.timeout(WITHIN) });
  } catch {
    throw new Error('issues_unreachable');
  }
  if (answer.status === 401 || answer.status === 403) throw new Error('issues_unauthorized');
  if (answer.status === 404) throw new Error('issues_not_found');
  if (!answer.ok) throw new Error('issues_failed');
  return (await answer.json()) as T;
}

async function linear<T>(key: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const said = await ask<{ data?: T; errors?: { message: string; extensions?: { code?: string } }[] }>(
    'https://api.linear.app/graphql',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: key },
      body: JSON.stringify({ query, variables }),
    },
  );
  if (said.errors?.length) {
    const code = said.errors[0]?.extensions?.code;
    throw new Error(code === 'AUTHENTICATION_ERROR' ? 'issues_unauthorized' : 'issues_failed');
  }
  if (!said.data) throw new Error('issues_failed');
  return said.data;
}

/** Linear's teams, the first it gives, and whether it has more. */
async function linearTeams(
  key: string,
): Promise<{ teams: { id: string; name: string; key: string }[]; more: boolean }> {
  const said = await linear<{
    teams: { nodes: { id: string; name: string; key: string }[]; pageInfo: { hasNextPage: boolean } };
  }>(key, `{ teams(first: ${TEAMS}) { nodes { id name key } pageInfo { hasNextPage } } }`);
  return { teams: said.teams.nodes, more: said.teams.pageInfo.hasNextPage };
}

function jira<T>(account: { site: string; email: string; token: string }, path: string): Promise<T> {
  const basic = Buffer.from(`${account.email}:${account.token}`).toString('base64');
  return ask<T>(`${account.site}${path}`, { headers: { authorization: `Basic ${basic}`, accept: 'application/json' } });
}
