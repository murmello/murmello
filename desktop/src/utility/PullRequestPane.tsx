import { type ReactNode, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { keyed } from '../lib/keyed.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { keepReading, keptReading } from '../model/kept.ts';
import type { Agent, PullRequestBrief, PullRequestInfo, PullRequestShown, WorkflowRun } from '../model/types.ts';
import { addToDraft } from '../model/ui.ts';
import { askPullRequest } from '../window/TopBar.tsx';
import { useSource } from '../world.tsx';
import { useAskTwice } from './ask-twice.ts';
import { Markdown } from './Markdown.tsx';
import { Reload } from './Reload.tsx';

/** How often what is shown is read again while its tab is shown: checks and reviews move on their own. Every `SOON`
 *  while something is under way (a check, or a workflow a merge started), every `EVERY` otherwise. */
const EVERY = 30_000;
const SOON = 8_000;
/** How long after a merge the workflows it starts may take to show: until then, none yet doesn't mean none. */
const STARTING = 120_000;
/** How many checks that passed are listed before they fold into one row. */
const PASSED_SHOWN = 5;
/** How long a remark may be before it is cut to its first lines, with a way to read all of it. */
const REMARK_SHOWN = 420;

type Read =
  | { kind: 'reading' }
  | { kind: 'none' }
  | { kind: 'elsewhere' }
  | { kind: 'gh'; why: 'missing' | 'signed-out' }
  | { kind: 'failed'; why: string }
  | { kind: 'shown'; pullRequest: PullRequestInfo; all: PullRequestBrief[]; runs: WorkflowRun[] | null };

const methods = [
  { id: 'squash', name: 'Squash and merge', note: 'One commit on the base' },
  { id: 'merge', name: 'Merge', note: 'A merge commit, every commit kept' },
  { id: 'rebase', name: 'Rebase and merge', note: 'Each commit put on the base' },
] as const;
type Method = (typeof methods)[number]['id'];

/** How a check or a workflow run stands, as its row marks it. */
type Standing = 'pass' | 'fail' | 'running' | 'queued' | 'skipped';
const standingWords: Record<Standing, string> = {
  pass: 'Passed',
  fail: 'Failed',
  running: 'Running',
  queued: 'Waiting to start',
  skipped: 'Skipped',
};

const kindOf = (pr: { state: PullRequestInfo['state']; draft: boolean }) =>
  pr.state === 'open' && pr.draft ? 'draft' : pr.state;
const kindWords = { open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed' } as const;

/** When a time was, as a person says it: "3 min ago", "yesterday". */
function ago(at: string): string {
  const then = Date.parse(at);
  if (!Number.isFinite(then)) return '';
  const minutes = Math.round((Date.now() - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** How long something took, or has taken so far when it has no end: "42s", "3m 02s", "1h 04m". */
function took(from: string | null, to: string | null): string {
  const start = from ? Date.parse(from) : Number.NaN;
  const end = to ? Date.parse(to) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** "1 failing · 2 running · 4 passed", of the counts that aren't zero. */
const counted = (...counts: [number, string][]) =>
  counts
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(' · ');

/** Whether something shown is still under way, so it is read again soon: a check running, GitHub still working out
 *  whether it merges, a workflow its merge started, or a merge so new that its workflows may not have started. */
function underWay(pr: PullRequestInfo, runs: WorkflowRun[] | null): boolean {
  if (pr.state === 'open') return pr.mergeable === 'unknown' || pr.checks.some((check) => check.state === 'pending');
  if (!pr.merged || !runs) return false;
  if (runs.some((run) => run.state === 'running' || run.state === 'queued')) return true;
  return !runs.length && Date.now() - Date.parse(pr.merged.at) < STARTING;
}

/**
 * Pull request: the one of the branch the agent works on, read through the GitHub CLI on its machine, and the others
 * asked from that branch, picked in the top row. Open, how far it is from merging: its checks and what reviewers said,
 * each failing check or remark handed to the agent in one press, and merging it. Merged, what the merge started: the
 * workflows run on the branch it went into, as they go. With none, a way to open one.
 */
export function PullRequestPane({ agent, showing }: { agent: Agent; showing: boolean }) {
  const source = useSource();
  // It opens on what was last read of this agent's, and reads again behind that.
  const [read, setRead] = useState<Read>(() => keptReading<Read>(`pull-request\n${agent.id}`) ?? { kind: 'reading' });
  useEffect(() => {
    if (read.kind !== 'reading' && read.kind !== 'failed') keepReading(`pull-request\n${agent.id}`, read);
  }, [agent.id, read]);
  // The one kept in view among a branch's several: picked by the person, or the one just merged or marked ready. It
  // holds while the repository stays on `branch` and no pull request newer than `newest` is opened from it.
  const [kept, setKept] = useState<{ number: number; branch: string | null; newest: number } | null>(null);
  // The branch the repository was on at the last read, which a pick is kept for.
  const branch = useRef<string | null>(null);
  // While another one was asked for and what is shown is still the one before.
  const [stale, setStale] = useState(false);
  const [doing, setDoing] = useState<'merge' | 'undraft' | null>(null);
  const [method, setMethod] = useState<Method>('squash');
  // Counts the reads asked, so an answer that comes after a later one was asked is dropped.
  const asked = useRef(0);
  const [, tick] = useReducer((count: number) => count + 1, 0);

  const show = useCallback((said: PullRequestShown) => {
    branch.current = said.branch;
    setStale(false);
    setRead(
      said.pullRequest
        ? { kind: 'shown', pullRequest: said.pullRequest, all: said.all, runs: said.runs }
        : said.github
          ? { kind: 'none' }
          : { kind: 'elsewhere' },
    );
  }, []);

  /** Reads it again. Rejects with why, in words, when it couldn't be read; an answer a later ask overtook is dropped
   *  without a word. */
  const readNow = useCallback((): Promise<void> => {
    asked.current += 1;
    const mine = asked.current;
    return source.pullRequest(agent.id, kept?.number).then(
      (said) => {
        if (mine !== asked.current) return;
        if ('gh' in said) return setRead({ kind: 'gh', why: said.gh });
        const newer = (each: PullRequestBrief) => kept && each.number > kept.newest && each.state === 'open';
        // What was kept in view is of another branch now, or a newer one was opened: the branch's own is read.
        if (kept && (said.branch !== kept.branch || said.all.some(newer))) return setKept(null);
        show(said);
      },
      (error: unknown) => {
        if (mine !== asked.current) return;
        const why = error instanceof Error ? error.message : 'It couldn’t be read.';
        setStale(false);
        // One already shown stays: a read that failed once is tried again by itself.
        setRead((now) => (now.kind === 'shown' ? now : { kind: 'failed', why }));
        throw new Error(why);
      },
    );
  }, [agent.id, kept, show, source]);
  /** A read nobody pressed for: what it couldn't read is in the tab, or tried again by itself. */
  const readQuietly = useCallback(() => void readNow().catch(() => undefined), [readNow]);
  /** A read pressed for from the tab's own words: why it failed is said. */
  const readAloud = () =>
    void readNow().catch((error: unknown) => toast(error instanceof Error ? error.message : 'It couldn’t be read.'));

  const busy = read.kind === 'shown' && underWay(read.pullRequest, read.runs);
  useEffect(() => {
    if (showing) readQuietly();
  }, [showing, readQuietly]);
  useEffect(() => {
    if (!showing) return;
    const every = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') readQuietly();
      },
      busy ? SOON : EVERY,
    );
    return () => window.clearInterval(every);
  }, [showing, readQuietly, busy]);
  // What is under way says how long it has been: drawn again each second.
  useEffect(() => {
    if (!showing || !busy) return;
    const each = window.setInterval(tick, 1000);
    return () => window.clearInterval(each);
  }, [showing, busy]);

  const give = (text: string) => {
    source.send(agent.id, text);
    toast(`Sent to ${agent.name}`);
  };
  const keep = (number: number, all: PullRequestBrief[]) =>
    setKept({ number, branch: branch.current, newest: Math.max(number, ...all.map((each) => each.number)) });
  const act = async (what: 'merge' | 'undraft', pr: PullRequestInfo) => {
    const done = (after: PullRequestShown) => {
      // A read asked before this is older than what it answered.
      asked.current += 1;
      toast(what === 'merge' ? 'Merged' : 'Ready for review');
      show(after);
      // It stays in view, where a branch with another one open would show that one next.
      keep(pr.number, after.all);
    };
    setDoing(what);
    try {
      done(
        what === 'merge'
          ? await source.mergePullRequest(agent.id, pr.number, method)
          : await source.undraftPullRequest(agent.id, pr.number),
      );
    } catch (error) {
      // A merge is answered with the pull request read afterwards, so a merge that went through fails with that read:
      // what GitHub says of it now decides whether it merged.
      const now = what === 'merge' ? await source.pullRequest(agent.id, pr.number).catch(() => null) : null;
      if (now && !('gh' in now) && now.pullRequest?.number === pr.number && kindOf(now.pullRequest) === 'merged')
        done(now);
      else
        toast(
          error instanceof Error ? error.message : what === 'merge' ? 'It didn’t merge.' : 'It couldn’t be marked.',
        );
    } finally {
      setDoing(null);
    }
  };

  const pr = read.kind === 'shown' ? read.pullRequest : null;
  const all = read.kind === 'shown' ? read.all : [];
  const kind = pr ? kindOf(pr) : null;

  return (
    <div className="pane p-pr" role="tabpanel" aria-label="Pull request">
      <div className="tbar">
        {pr && kind ? (
          <>
            {all.length > 1 ? (
              <Picker
                label="Pull request"
                look="tool"
                says={`#${pr.number}`}
                value={String(pr.number)}
                options={all.map((each) => ({
                  id: String(each.number),
                  name: `#${each.number} ${each.title}`,
                  note: `${kindWords[kindOf(each)]} · into ${each.base}`,
                }))}
                onPick={(id) => {
                  if (Number(id) === pr.number) return;
                  setStale(true);
                  keep(Number(id), all);
                }}
              />
            ) : (
              <span className="tstat pr-number">#{pr.number}</span>
            )}
            <span className={cx('pr-state', `is-${kind}`)}>
              <Icon name={kind === 'merged' ? 'merge' : 'pr'} size="sm" />
              {kindWords[kind]}
            </span>
          </>
        ) : (
          <span className="tstat">Pull request</span>
        )}
        <span className="grow" />
        <Reload read={readNow} />
        <IconButton
          icon="open"
          label="Open on GitHub"
          disabled={!pr}
          onClick={() => pr && source.browser?.outside(pr.url)}
        />
        <IconButton
          icon="at"
          label={
            pr
              ? `Mention this pull request in your reply, for ${agent.name} to read`
              : 'Open a pull request to mention it in your reply'
          }
          disabled={!pr}
          onClick={() => pr && addToDraft(agent.id, `${pr.url} `)}
        />
      </div>
      {read.kind === 'reading' ? <p className="pr-quiet">Reading the pull request…</p> : null}
      {read.kind === 'none' ? (
        <Empty
          icon="pr"
          title="No pull request for this branch"
          actions={[
            { words: 'Open a pull request', icon: 'pr', kind: 'pri', run: () => askPullRequest(agent.id) },
            {
              words: `Ask ${agent.name} to`,
              kind: 'quiet',
              run: () => give('Open a pull request for the work on this branch, and tell me its address.'),
            },
          ]}
        >
          Open one to have its checks, its reviews and merging it here.
        </Empty>
      ) : null}
      {read.kind === 'elsewhere' ? (
        <Empty icon="pr" title="This repository isn’t on GitHub">
          Pull requests show here for a repository with a GitHub remote.
        </Empty>
      ) : null}
      {read.kind === 'gh' ? (
        <Empty
          icon="pr"
          title={read.why === 'missing' ? 'The GitHub CLI isn’t here' : 'The GitHub CLI isn’t signed in'}
          actions={[{ words: 'Look again', icon: 'reload', run: readAloud }]}
        >
          {read.why === 'missing'
            ? 'Pull requests are read through it. Install it with brew install gh, then sign in with gh auth login.'
            : 'Pull requests are read through it. Run gh auth login in a terminal, then look again.'}
        </Empty>
      ) : null}
      {read.kind === 'failed' ? (
        <Empty
          icon="pr"
          title="The pull request couldn’t be read"
          actions={[{ words: 'Try again', icon: 'reload', run: readAloud }]}
        >
          {read.why}
        </Empty>
      ) : null}
      {read.kind === 'shown' ? (
        <Shown
          pullRequest={read.pullRequest}
          runs={read.runs}
          stale={stale}
          agentName={agent.name}
          give={give}
          open={(url) => source.browser?.outside(url)}
          doing={doing}
          method={method}
          setMethod={setMethod}
          merge={() => void act('merge', read.pullRequest)}
          undraft={() => void act('undraft', read.pullRequest)}
        />
      ) : null}
    </div>
  );
}

function Mark({ standing, says }: { standing: Standing; says?: string }) {
  return (
    <span className={cx('pr-mark', `is-${standing}`)} role="img" aria-label={says ?? standingWords[standing]}>
      {standing === 'pass' ? <Icon name="check" size="sm" /> : null}
      {standing === 'fail' ? <Icon name="x" size="sm" /> : null}
    </span>
  );
}

/** One check or one workflow run: how it stands, its name, a few quiet words after it, and what can be done with it. */
function Row({
  standing,
  says,
  name,
  note,
  give,
  url,
  open,
}: {
  standing: Standing;
  /** What the mark is read out as, where the standing's own word isn't it. */
  says?: string;
  name: string;
  note: string;
  /** Hands it to the agent, on a button saying so: for one that failed. */
  give?: { words: string; run: () => void };
  url: string | null;
  open: (url: string) => void;
}) {
  return (
    <li>
      <Mark standing={standing} {...(says ? { says } : {})} />
      <span className="pr-name clip">{name}</span>
      {note ? <small className="clip">{note}</small> : null}
      <span className="grow" />
      {give ? (
        <Button kind="quiet" small onClick={give.run}>
          {give.words}
        </Button>
      ) : null}
      {url ? <IconButton icon="open" small label="Open its page on GitHub" onClick={() => open(url)} /> : null}
    </li>
  );
}

function Section({ title, summary, children }: { title: string; summary?: string; children?: ReactNode }) {
  return (
    <section className="pr-section">
      <h6>
        {title}
        {summary ? <small>{summary}</small> : null}
      </h6>
      {children}
    </section>
  );
}

/** What a pull request's description says, folded until asked for. What its template left in comments is left out. */
function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const said = text.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!said) return null;
  return (
    <section className="pr-section pr-about">
      <button type="button" className="pr-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'down' : 'right'} size="sm" />
        Description
      </button>
      {open ? <Markdown text={said} label="The pull request’s description" /> : null}
    </section>
  );
}

/** What someone said on the pull request: a long one cut to its first lines until asked for whole. */
function Remark({
  author,
  verdict,
  at,
  body,
  give,
  agentName,
}: {
  author: string;
  verdict: string;
  at: string;
  body: string;
  give: () => void;
  agentName: string;
}) {
  const [whole, setWhole] = useState(false);
  const long = body.length > REMARK_SHOWN || body.split('\n').length > 6;
  return (
    <li>
      <div className="pr-remark-head">
        <b className="clip">{author || 'Someone'}</b>
        {verdict === 'changes_requested' ? <span className="pr-tag bad">Changes</span> : null}
        {verdict === 'approved' ? <span className="pr-tag ok">Approved</span> : null}
        <small>{ago(at)}</small>
        <span className="grow" />
        <Button kind="quiet" small onClick={give}>
          Give to {agentName}
        </Button>
      </div>
      <p className={cx(long && !whole && 'cut')}>{body}</p>
      {long ? (
        <button type="button" className="pr-more" onClick={() => setWhole(!whole)}>
          {whole ? 'Show less' : 'Show all of it'}
        </button>
      ) : null}
    </li>
  );
}

function Shown({
  pullRequest: pr,
  runs,
  stale,
  agentName,
  give,
  open,
  doing,
  method,
  setMethod,
  merge,
  undraft,
}: {
  pullRequest: PullRequestInfo;
  runs: WorkflowRun[] | null;
  stale: boolean;
  agentName: string;
  give: (text: string) => void;
  open: (url: string) => void;
  doing: 'merge' | 'undraft' | null;
  method: Method;
  setMethod: (method: Method) => void;
  merge: () => void;
  undraft: () => void;
}) {
  const [allPassed, setAllPassed] = useState(false);
  // A merge isn't taken back from here, and may start a deploy: Merge asks once more, in place.
  const merges = useAskTwice(merge);
  const failing = pr.checks.filter((check) => check.state === 'fail');
  const pending = pr.checks.filter((check) => check.state === 'pending');
  const passed = pr.checks.filter((check) => check.state === 'pass');
  const rest = pr.checks.filter((check) => check.state === 'pass' || check.state === 'skipped');
  // Those that passed fold into one row once there are many: what fails or still runs is what is looked for.
  const folded = rest.length > PASSED_SHOWN && !allPassed;
  const where = `pull request #${pr.number} (${pr.url})`;
  // Remarks worth handing on: reviews that said something, and comments, the latest first.
  const remarks = [
    ...pr.reviews
      .filter((review) => review.body.trim())
      .map((review) => ({ author: review.author, body: review.body.trim(), at: review.at, verdict: review.state })),
    ...pr.comments.map((comment) => ({ ...comment, body: comment.body.trim(), verdict: '' })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  // What stands between it and merging, the first that does: said in the bar at the foot, beside the way to merge.
  const blocked: { words: string; bad: boolean } | null =
    pr.state !== 'open'
      ? null
      : pr.draft
        ? { words: 'It’s a draft.', bad: false }
        : pr.mergeable === 'conflicting'
          ? { words: `It conflicts with ${pr.base}.`, bad: true }
          : failing.length
            ? { words: failing.length === 1 ? 'A check fails.' : `${failing.length} checks fail.`, bad: true }
            : pr.review === 'changes'
              ? { words: 'A reviewer asked for changes.', bad: true }
              : pending.length
                ? { words: 'Checks are still running.', bad: false }
                : pr.review === 'required'
                  ? { words: 'Waiting for a review.', bad: false }
                  : null;

  return (
    <div className={cx('pr', stale && 'is-stale')} aria-busy={stale}>
      <div className="pr-body">
        <header className="pr-head">
          <h3>{pr.title}</h3>
          <p className="pr-meta">
            <span className="mono">{pr.head}</span> into <span className="mono">{pr.base}</span>
            {` · ${pr.files} file${pr.files === 1 ? '' : 's'} · `}
            <span className="add">+{pr.additions}</span> <span className="del">&minus;{pr.deletions}</span>
          </p>
          {pr.merged ? (
            <p className="pr-meta">
              Merged {ago(pr.merged.at)}
              {pr.merged.by ? ` by ${pr.merged.by}` : ''}
              {pr.merged.commit ? (
                <>
                  {' · '}
                  <span className="mono">{pr.merged.commit.slice(0, 7)}</span>
                </>
              ) : null}
            </p>
          ) : null}
        </header>

        <Description text={pr.body} />

        {pr.merged ? <AfterMerge pr={pr} runs={runs} agentName={agentName} give={give} open={open} /> : null}

        <Section
          title="Checks"
          summary={
            pr.checks.length
              ? counted([failing.length, 'failing'], [pending.length, 'running'], [passed.length, 'passed'])
              : 'None'
          }
        >
          {pr.checks.length ? (
            <ul className="pr-rows">
              {keyed([...failing, ...pending, ...(folded ? [] : rest)], (check) => `${check.name} ${check.url}`).map(
                ({ item: check, key }) => (
                  <Row
                    key={key}
                    standing={check.state === 'pending' ? 'running' : check.state}
                    name={check.name}
                    note={[check.workflow, check.state === 'skipped' ? 'Skipped' : took(check.started, check.ended)]
                      .filter(Boolean)
                      .join(' · ')}
                    {...(check.state === 'fail'
                      ? {
                          give: {
                            words: `Give to ${agentName}`,
                            run: () =>
                              give(
                                `The check “${check.name}” fails on ${where}${check.url ? `: ${check.url}` : ''}. Find out why and fix it.`,
                              ),
                          },
                        }
                      : {})}
                    url={check.url}
                    open={open}
                  />
                ),
              )}
              {rest.length > PASSED_SHOWN ? (
                <li className="pr-rest">
                  <button type="button" className="pr-more" onClick={() => setAllPassed(!allPassed)}>
                    {allPassed ? 'Show fewer' : `Show the other ${rest.length}`}
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
        </Section>

        <Section
          title="Review"
          summary={
            pr.review === 'approved'
              ? 'Approved'
              : pr.review === 'changes'
                ? 'Changes asked for'
                : pr.review === 'required'
                  ? 'Waiting for a review'
                  : 'None required'
          }
        >
          {remarks.length ? (
            <ul className="pr-remarks">
              {keyed(remarks, (remark) => `${remark.author} ${remark.at}`).map(({ item: remark, key }) => (
                <Remark
                  key={key}
                  author={remark.author}
                  verdict={remark.verdict}
                  at={remark.at}
                  body={remark.body}
                  agentName={agentName}
                  give={() =>
                    give(`${remark.author || 'A reviewer'} said on ${where}:\n\n${remark.body}\n\nAddress it.`)
                  }
                />
              ))}
            </ul>
          ) : (
            <p className="pr-none">No remarks yet.</p>
          )}
        </Section>
      </div>

      {pr.state === 'open' ? (
        <footer className="pr-foot">
          <small className={cx(blocked?.bad && 'bad')}>{blocked ? blocked.words : 'Ready to merge.'}</small>
          {pr.mergeable === 'conflicting' ? (
            <Button
              kind="quiet"
              small
              onClick={() =>
                give(
                  `Pull request #${pr.number} (${pr.url}) conflicts with its base branch ${pr.base}. Bring ${pr.base} into ${pr.head}, settle the conflicts, and push.`,
                )
              }
            >
              Give to {agentName}
            </Button>
          ) : null}
          <span className="pr-do">
            {pr.draft ? (
              <Button kind="pri" small disabled={doing !== null} onClick={undraft}>
                {doing === 'undraft' ? 'Marking…' : 'Ready for review'}
              </Button>
            ) : (
              <>
                <Picker
                  label="How it merges"
                  value={method}
                  options={[...methods]}
                  onPick={(id) => setMethod(id as Method)}
                />
                <Button
                  kind="pri"
                  small
                  disabled={doing !== null || pr.mergeable === 'conflicting'}
                  onClick={merges.press}
                >
                  {doing === 'merge' ? 'Merging…' : merges.sure ? `Merge #${pr.number}?` : 'Merge'}
                </Button>
              </>
            )}
          </span>
        </footer>
      ) : null}
    </div>
  );
}

/** What the merge started: the workflows run on the branch it went into, the ones that failed first, each with how
 *  long it took or has been running. One that failed is handed to the agent in one press. */
function AfterMerge({
  pr,
  runs,
  agentName,
  give,
  open,
}: {
  pr: PullRequestInfo;
  runs: WorkflowRun[] | null;
  agentName: string;
  give: (text: string) => void;
  open: (url: string) => void;
}) {
  const order: WorkflowRun['state'][] = ['fail', 'running', 'queued', 'cancelled', 'pass', 'skipped'];
  const sorted = [...(runs ?? [])].sort(
    (a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.workflow.localeCompare(b.workflow),
  );
  const count = (state: WorkflowRun['state']) => sorted.filter((run) => run.state === state).length;
  const starting = pr.merged ? Date.now() - Date.parse(pr.merged.at) < STARTING : false;
  return (
    <Section
      title="After the merge"
      summary={
        counted(
          [count('fail'), 'failed'],
          [count('running'), 'running'],
          [count('queued'), 'waiting'],
          [count('pass'), 'passed'],
        ) || `On ${pr.base}`
      }
    >
      {sorted.length ? (
        <ul className="pr-rows">
          {keyed(sorted, (run) => run.id).map(({ item: run, key }) => (
            <Row
              key={key}
              standing={run.state === 'cancelled' ? 'skipped' : run.state}
              {...(run.state === 'cancelled' ? { says: 'Cancelled' } : {})}
              name={run.workflow}
              note={[
                run.state === 'pass' ? '' : run.state === 'cancelled' ? 'Cancelled' : standingWords[run.state],
                run.state === 'queued' || run.state === 'skipped' ? '' : took(run.started, run.ended),
              ]
                .filter(Boolean)
                .join(' · ')}
              {...(run.state === 'fail'
                ? {
                    give: {
                      words: `Give to ${agentName}`,
                      run: () =>
                        give(
                          `The workflow “${run.workflow}” failed on ${pr.base} after pull request #${pr.number} (${pr.url}) was merged: ${run.url}. Find out why and fix it.`,
                        ),
                    },
                  }
                : {})}
              url={run.url || null}
              open={open}
            />
          ))}
        </ul>
      ) : (
        <p className="pr-none">
          {runs === null
            ? 'Its workflows couldn’t be read.'
            : starting
              ? `Waiting for the workflows on ${pr.base} to start…`
              : 'The merge started no workflows.'}
        </p>
      )}
    </Section>
  );
}
