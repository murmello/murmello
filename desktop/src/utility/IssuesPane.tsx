import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Issue, IssueList, IssueScope, IssueStateKind, Tracker } from '../../shell/bridge.ts';
import { cx, Empty, Icon, IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { carryIssue, giveIssueSaying, type HandedIssue, ISSUE_DRAG, TRACKER_NAMES } from '../model/given-issue.ts';
import { actionName, type IssueAction, issueActions } from '../model/issue-actions.ts';
import {
  chooseIssues,
  forgetIssueScope,
  type IssueChoices,
  type IssuesSource,
  issueChoices,
  issueConnections,
  issuesDemo,
  readIssueConnections,
} from '../model/issue-connections.ts';
import { keepReading, keptReading } from '../model/kept.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { addToDraft } from '../model/ui.ts';
import { ConnectForm } from '../screens/Connections.tsx';
import { showSettings } from '../screens/Settings.tsx';
import { useSource } from '../world.tsx';
import { Markdown } from './Markdown.tsx';
import { Reload } from './Reload.tsx';

/** What a tracker's failure says to the person. */
const said: Record<string, string> = {
  issues_unauthorized: 'The tracker didn’t accept those keys. Check them, then try again.',
  issues_unreachable: 'The tracker couldn’t be reached. Check the connection, then try again.',
  issues_not_connected: 'Connect the tracker first.',
  issues_fields_missing: 'Fill in every field.',
  issues_not_found: 'That isn’t there anymore.',
  issues_unsealed: 'This computer can’t keep the keys safely, so they weren’t kept.',
  issues_failed: 'Something went wrong. Try again in a moment.',
};
const words = (code: string) => said[code] ?? said.issues_failed ?? '';

const names = TRACKER_NAMES;
/** What a list is of, in the tracker's words for the person: a Linear team is called a workspace, a Jira board a board. */
const scopeWord: Record<Tracker, string> = { linear: 'workspace', jira: 'board' };

/**
 * Issues: the person's Linear or Jira, connected with their own keys (kept encrypted by this computer; Settings'
 * Connections changes them). A workspace (Linear's team) or board found by typing, only theirs or everyone's, only the
 * active cycle's or sprint's, words to find; the issues by the states they are in, the board's own columns for Jira. An
 * issue opens to its description. It is given to an agent for one of the person's actions (Work on it, Plan, Review…,
 * `model/issue-actions.ts`): dragged onto a conversation and dropped on the action's zone, or picked under Give to.
 */
export function IssuesPane({ agent, showing }: { agent: Agent; showing: boolean }) {
  const known = useStore(issueConnections, (state) => state);
  const demo = useStore(issuesDemo, (state) => state);
  const choices = useStore(issueChoices, (state) => state);
  // Asked as the tab opens. Every place that shows the trackers hears the answer, and hears of one connected or
  // disconnected anywhere else.
  useEffect(readIssueConnections, []);

  const app = shell();
  if (!app)
    return (
      <Pane>
        <Empty icon="issues" title="Issues need the app">
          Open Murmello’s app to connect Linear or Jira.
        </Empty>
      </Pane>
    );
  // An app whose shell is older than this page has no trackers to ask: said, not waited on forever.
  if (known === 'unanswered')
    return (
      <Pane>
        <Empty icon="issues" title="Restart Murmello to use Issues">
          This window’s app is older than its page. Quit it and open it again.
        </Empty>
      </Pane>
    );
  if (!known)
    return (
      <Pane>
        <p className="is-quiet">Reading…</p>
      </Pane>
    );
  const connections = demo ? demo.withJiraDemo(known) : known;
  const connected = (['linear', 'jira'] as const).filter((each) => connections[each]);
  if (!connected.length)
    return (
      <Pane>
        <Connect />
      </Pane>
    );
  const tracker = choices.tracker && connections[choices.tracker] ? choices.tracker : (connected[0] as Tracker);
  const made = tracker === 'jira' && demo?.isJiraDemo(connections) ? demo.jiraDemo : null;
  return (
    <Pane>
      <Board
        key={tracker}
        agent={agent}
        showing={showing}
        tracker={tracker}
        trackers={connected}
        issues={made ?? app.issues}
        demo={made !== null}
        choices={{ ...choices, tracker }}
      />
    </Pane>
  );
}

function Pane({ children }: { children: ReactNode }) {
  return (
    <div className="pane p-issues" role="tabpanel" aria-label="Issues">
      {children}
    </div>
  );
}

/** Connecting a tracker when none is: Linear or Jira, one form at a time. */
function Connect() {
  const [tracker, setTracker] = useState<Tracker>('linear');
  return (
    <div className="is-connect">
      <div className="seg is-which" role="group" aria-label="Tracker">
        {(['linear', 'jira'] as const).map((each) => (
          <button
            key={each}
            type="button"
            className={cx(each === tracker && 'on')}
            aria-pressed={each === tracker}
            onClick={() => setTracker(each)}
          >
            {names[each]}
          </button>
        ))}
      </div>
      <div className="is-card">
        <ConnectForm key={tracker} service={tracker} />
      </div>
    </div>
  );
}

const kindOrder: IssueStateKind[] = ['review', 'doing', 'todo', 'backlog', 'other', 'done'];

/** What stands in a failed read's place when the tracker's own answer has no code. */
const FAILED = 'issues_failed';

function Board({
  agent,
  showing,
  tracker,
  trackers,
  issues,
  demo,
  choices,
}: {
  agent: Agent;
  showing: boolean;
  tracker: Tracker;
  trackers: Tracker[];
  issues: IssuesSource;
  /** The made-up Jira, said in the list's summary. */
  demo: boolean;
  choices: IssueChoices;
}) {
  const source = useSource();
  const scope = choices.scopes[tracker] ?? null;
  const [text, setText] = useState('');
  const [list, setList] = useState<IssueList | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [shut, setShut] = useState<Record<string, boolean>>({});
  // Sprints only where the board runs them; Linear's teams have cycles, the question asked of every team.
  const periods = tracker === 'linear' || scope?.sprints === true;
  const what = scopeWord[tracker];
  const alive = useRef(true);
  const scopesSoon = useRef<number | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(scopesSoon.current);
    };
  }, []);

  // The workspaces or boards to pick from, found as the picker opens and by what is typed in it. Each ask is counted,
  // so an answer that comes after a later one was asked is dropped.
  const [scopes, setScopes] = useState<{ found: IssueScope[]; more: boolean; says: string }>({
    found: [],
    more: false,
    says: 'Looking…',
  });
  const scopesAsked = useRef(0);
  const findScopes = useCallback(
    (typed: string) => {
      scopesAsked.current += 1;
      const mine = scopesAsked.current;
      const answered = (found: IssueScope[], more: boolean, says: string) => {
        if (mine === scopesAsked.current && alive.current) setScopes({ found, more, says });
      };
      window.clearTimeout(scopesSoon.current);
      // Words a moment after the last key; the list as it opens, at once.
      scopesSoon.current = window.setTimeout(
        () =>
          void issues.scopes(tracker, typed).then(
            (outcome) =>
              'failed' in outcome
                ? answered([], false, words(outcome.failed))
                : answered(outcome.done.scopes, outcome.done.more, `No ${what} matches.`),
            () => answered([], false, words(FAILED)),
          ),
        typed ? 200 : 0,
      );
    },
    [issues, tracker, what],
  );

  // Each issue's description, asked of the tracker once between two reads of the list: opening an issue and giving
  // it read the same one. One that couldn't be read rejects with why, and is asked again the next time.
  const described = useRef(new Map<string, Promise<string>>());
  const describe = useCallback(
    (issue: Issue): Promise<string> => {
      const kept = described.current.get(issue.id);
      if (kept) return kept;
      const asked = issues.detail(tracker, tracker === 'jira' ? issue.key : issue.id).then(
        (outcome) => {
          if ('done' in outcome) return outcome.done.description;
          throw new Error(words(outcome.failed));
        },
        () => {
          throw new Error(words(FAILED));
        },
      );
      asked.catch(() => {
        if (described.current.get(issue.id) === asked) described.current.delete(issue.id);
      });
      described.current.set(issue.id, asked);
      return asked;
    },
    [issues, tracker],
  );

  // Counts the reads asked, so an answer that comes after a later one was asked is dropped.
  const asked = useRef(0);
  // What a list is kept under for this run of the app: its workspace or board and its filters, without words to find.
  const listName = scope ? ['issues', tracker, scope.id, choices.mine, periods && choices.current].join('\n') : null;
  // Another workspace or board, or another filter: the list before was of something else, and isn't shown under this
  // one's name while its own is read. Its own as last read shows meanwhile, in any agent's tab. Words to find narrow
  // the same list, which stays until the narrowed one is in.
  useEffect(() => {
    asked.current += 1;
    setList((listName ? keptReading<IssueList>(listName) : undefined) ?? null);
    setWrong(null);
  }, [listName]);

  /** Reads the list again. Rejects with why, in words, when it couldn't be read; an answer a later ask overtook is
   *  dropped without a word. A list already shown stays through a read that failed. */
  const read = useCallback((): Promise<void> => {
    if (!scope) return Promise.resolve();
    asked.current += 1;
    const mine = asked.current;
    const late = () => mine !== asked.current || !alive.current;
    const failed = (code: string) => {
      setReading(false);
      // A workspace or board the tracker doesn't have (gone since, or never this account's) is let go of, so the
      // person picks one again.
      if (code === 'issues_not_found') return forgetIssueScope(tracker);
      setWrong(words(code));
      throw new Error(words(code));
    };
    setReading(true);
    described.current.clear();
    return issues
      .list({ tracker, scope: scope.id, mine: choices.mine, current: periods && choices.current, text })
      .then(
        (outcome) => {
          if (late()) return;
          if ('failed' in outcome) return failed(outcome.failed);
          setReading(false);
          setWrong(null);
          setList(outcome.done);
          if (listName && !text) keepReading(listName, outcome.done);
        },
        () => {
          if (!late()) failed(FAILED);
        },
      );
  }, [issues, tracker, scope, choices.mine, choices.current, periods, text, listName]);
  /** A read nobody pressed for: what it couldn't read is in the tab. */
  const readQuietly = useCallback(() => void read().catch(() => undefined), [read]);

  // Read as the choices change, words a moment after the last key; again every minute while shown.
  useEffect(() => {
    if (!showing) return;
    const soon = window.setTimeout(readQuietly, 250);
    const every = window.setInterval(() => {
      if (document.visibilityState === 'visible') readQuietly();
    }, 60_000);
    return () => {
      window.clearTimeout(soon);
      window.clearInterval(every);
    };
  }, [readQuietly, showing]);

  const actions = useStore(issueActions, (state) => state);
  const give = (handed: HandedIssue, action: IssueAction) =>
    giveIssueSaying((text) => source.send(agent.id, text), agent.name, handed, action).then((said) =>
      toast(said, 4000),
    );

  const groups = (list?.groups ?? []).filter((group) => group.issues.length);
  const total = groups.reduce((sum, group) => sum + group.issues.length, 0);
  const choose = (change: Partial<IssueChoices>) => chooseIssues((now) => ({ ...now, ...change }));

  return (
    <div className="is-board">
      <div className="tbar">
        {trackers.length > 1 ? (
          <div className="seg" role="group" aria-label="Tracker">
            {trackers.map((each) => (
              <button
                key={each}
                type="button"
                className={cx(each === tracker && 'on')}
                aria-pressed={each === tracker}
                onClick={() => choose({ tracker: each })}
              >
                {names[each]}
              </button>
            ))}
          </div>
        ) : null}
        <Picker
          label={`The ${what} whose issues show: ${scope?.name ?? 'none picked'}`}
          look="tool"
          icon={tracker === 'linear' ? 'workspace' : 'issues'}
          says={scope?.name ?? `Pick a ${what}`}
          value={scope?.id ?? null}
          options={scopes.found.map((each) => ({ id: each.id, name: each.name, note: each.note }))}
          search={`Find a ${what}`}
          onSearch={findScopes}
          none={scopes.says}
          {...(scopes.more
            ? {
                foot:
                  tracker === 'jira'
                    ? `The first ${scopes.found.length} boards. Type a name to find another.`
                    : `The first ${scopes.found.length} workspaces: Linear lists no more than these here.`,
              }
            : {})}
          onPick={(id) => {
            const picked = scopes.found.find((each) => each.id === id);
            if (picked) chooseIssues((now) => ({ ...now, scopes: { ...now.scopes, [tracker]: picked } }));
          }}
        />
        <span className="grow" />
        <Reload read={read} disabled={!scope} />
      </div>
      {scope ? (
        <div className="is-tools">
          <div className="seg" role="group" aria-label="Whose">
            <button
              type="button"
              className={cx(choices.mine && 'on')}
              aria-pressed={choices.mine}
              onClick={() => choose({ mine: true })}
            >
              Mine
            </button>
            <button
              type="button"
              className={cx(!choices.mine && 'on')}
              aria-pressed={!choices.mine}
              onClick={() => choose({ mine: false })}
            >
              All
            </button>
          </div>
          {periods ? (
            <button
              type="button"
              className={cx('chip pick', choices.current && 'on')}
              aria-pressed={choices.current}
              onClick={() => choose({ current: !choices.current })}
            >
              {tracker === 'linear' ? 'Current cycle' : 'Active sprint'}
            </button>
          ) : null}
          <div className="field is-find">
            <Icon name="search" size="sm" />
            <input
              type="text"
              spellCheck={false}
              placeholder="Find an issue"
              aria-label="Find an issue"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      {!scope ? (
        <Empty icon="issues" title={`Pick a ${what}`}>
          {tracker === 'linear' ? 'Its issues show here, by their state.' : 'Its issues show here, in its columns.'}
        </Empty>
      ) : list ? (
        <div className="is-list" aria-busy={reading}>
          <p className="is-summary">
            {[
              list.period && periods && choices.current ? list.period : '',
              // The tracker gives the ones changed last first, and no more than these at once.
              list.more ? `the first ${total} issues, of more` : `${total} issue${total === 1 ? '' : 's'}`,
              choices.mine ? 'assigned to you' : '',
              demo ? 'demo data' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {groups.length ? null : <p className="is-quiet">No issues match.</p>}
          {[...groups]
            .sort((a, b) => (tracker === 'jira' ? 0 : kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind)))
            .map((group) => {
              const closed = shut[group.id] ?? group.kind === 'done';
              return (
                <section key={group.id} className="is-group">
                  <button
                    type="button"
                    className="is-group-head"
                    aria-expanded={!closed}
                    onClick={() => setShut({ ...shut, [group.id]: !closed })}
                  >
                    <Icon name={closed ? 'right' : 'down'} size="sm" />
                    <i className={cx('is-dot', `k-${group.kind}`)} />
                    <b>{group.name}</b>
                    <small>{group.issues.length}</small>
                  </button>
                  {closed ? null : (
                    <ul>
                      {group.issues.map((issue) => (
                        <IssueRow
                          key={issue.id}
                          issue={issue}
                          tracker={tracker}
                          state={group.name}
                          describe={describe}
                          open={open === issue.id}
                          toggle={() => setOpen(open === issue.id ? null : issue.id)}
                          actions={actions}
                          give={give}
                          agent={agent}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          {total ? <p className="is-hint">Drag an issue onto the conversation to give it to {agent.name}.</p> : null}
        </div>
      ) : wrong ? (
        <Empty
          icon="issues"
          title="The issues couldn’t be read"
          actions={[{ words: 'Try again', icon: 'reload', run: readQuietly }]}
        >
          {wrong}
        </Empty>
      ) : (
        <p className="is-quiet">Reading the issues…</p>
      )}
    </div>
  );
}

/** Initials of a name, for an assignee's small badge. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

/** The choice under Give to that opens Settings where the actions are changed; no action's id starts as it does. */
const EDIT = ':edit';

/** An issue's description as its row has it: its words, or why they couldn't be read. */
type Described = { text: string } | { failed: string };

/** One issue: its row, which opens it and can be dragged onto a conversation, and opened, its description and what
 *  can be done with it. */
function IssueRow({
  issue,
  tracker,
  state,
  describe,
  open,
  toggle,
  actions,
  give,
  agent,
}: {
  issue: Issue;
  tracker: Tracker;
  /** The state it is in, as its tracker names it. */
  state: string;
  describe: (issue: Issue) => Promise<string>;
  open: boolean;
  toggle: () => void;
  actions: IssueAction[];
  give: (handed: HandedIssue, action: IssueAction) => Promise<void>;
  agent: Agent;
}) {
  const source = useSource();
  const handed = useMemo<HandedIssue>(
    () => ({ issue, tracker, state, description: () => describe(issue) }),
    [issue, tracker, state, describe],
  );
  const [description, setDescription] = useState<Described | null>(null);
  const [giving, setGiving] = useState(false);
  useEffect(() => {
    if (!open || description !== null) return;
    let asked = true;
    handed.description().then(
      (text) => {
        if (asked) setDescription({ text });
      },
      (error: unknown) => {
        if (asked) setDescription({ failed: error instanceof Error ? error.message : words(FAILED) });
      },
    );
    return () => {
      asked = false;
    };
  }, [open, description, handed]);
  const picked = (id: string) => {
    if (id === EDIT) return showSettings('issues');
    const action = actions.find((each) => each.id === id);
    if (!action) return;
    setGiving(true);
    void give(handed, action).finally(() => setGiving(false));
  };
  const about = [state, issue.priority, issue.assignee ? `Assigned to ${issue.assignee}` : 'Unassigned']
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={cx('is-issue', open && 'open')}>
      <button
        type="button"
        className="is-row"
        aria-expanded={open}
        onClick={toggle}
        draggable
        onDragStart={(event) => {
          // Its address goes too, for a drop on a text box or another app.
          event.dataTransfer.setData(ISSUE_DRAG, issue.key);
          event.dataTransfer.setData('text/plain', issue.url);
          event.dataTransfer.effectAllowed = 'copy';
          carryIssue(handed);
        }}
      >
        <span className="is-key">{issue.key}</span>
        <span className="is-title">{issue.title}</span>
        {issue.priority ? (
          <span className="is-pri" role="img" aria-label={`${issue.priority} priority`} data-tip={issue.priority}>
            {priorityMark(issue.priority)}
          </span>
        ) : null}
        {issue.assignee ? (
          <span className="is-who" role="img" aria-label={`assigned to ${issue.assignee}`} data-tip={issue.assignee}>
            {initials(issue.assignee)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="is-detail">
          <p className="is-about">{about}</p>
          {description === null ? (
            <p className="is-quiet">Reading it…</p>
          ) : 'failed' in description ? (
            <p className="is-quiet">
              Its description couldn’t be read. {description.failed}{' '}
              <button type="button" className="link" onClick={() => setDescription(null)}>
                Try again
              </button>
            </p>
          ) : !description.text.trim() ? (
            <p className="is-quiet">No description.</p>
          ) : tracker === 'linear' ? (
            // Linear's descriptions are Markdown; Jira's come as plain words.
            <Markdown text={description.text.trim()} label={`The description of ${issue.key}`} />
          ) : (
            <p className="is-desc">{description.text.trim()}</p>
          )}
          <div className="is-detail-acts">
            <Picker
              label={`Give ${issue.key} to ${agent.name}`}
              look="primary"
              says={giving ? 'Giving…' : `Give to ${agent.name}`}
              value={null}
              disabled={giving}
              options={[
                ...actions.map((each) => ({ id: each.id, name: actionName(each), icon: each.icon })),
                { id: EDIT, name: 'Change these…', icon: 'gear' },
              ]}
              onPick={picked}
            />
            <IconButton
              icon="at"
              label={`Mention ${issue.key} in your reply, for ${agent.name} to read`}
              onClick={() => addToDraft(agent.id, `${issue.key} ${issue.url} `)}
            />
            <span className="grow" />
            <IconButton
              icon="open"
              label={`Open in ${names[tracker]}`}
              onClick={() => source.browser?.outside(issue.url)}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** A priority as a short mark: Urgent and Highest stand out, the rest are quiet. */
function priorityMark(priority: string): string {
  const name = priority.toLowerCase();
  if (/urgent|highest|blocker|critical/.test(name)) return '!!';
  if (/high/.test(name)) return '↑';
  if (/low/.test(name)) return '↓';
  return '·';
}
