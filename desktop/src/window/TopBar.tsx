import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { BranchMenu, branchNameProblem } from '../agent/BranchMenu.tsx';
import { Button, cx, Icon, IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { useNow } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import type { WorktreeOutcome } from '../model/source.ts';
import { createStore, useStore } from '../model/store.ts';
import type { Agent, GitWorktree, UncommittedWork, WorktreeState } from '../model/types.ts';
import { go, showTab, ui } from '../model/ui.ts';
import { landable } from '../model/worktree.ts';
import { forgetWorktreeSize, measureWorktrees, useWorktreeSizes } from '../model/worktree-sizes.ts';
import { Sheet } from '../screens/Sheet.tsx';
import { RepositoryPicker } from '../utility/RepositoryPicker.tsx';
import { useSource, useWorld } from '../world.tsx';
import {
  factsOf,
  finished,
  homely,
  RemoveFinished,
  RemoveWorktree,
  removable,
  sizeOf,
  workingIn,
} from './worktrees.tsx';

export const pullRequestAsked = createStore<string | null>(null);
export const askPullRequest = (agent: string) => pullRequestAsked.set(agent);

const folderName = (folder: string) => folder.split('/').filter(Boolean).at(-1) ?? folder;

export function TopBar() {
  const route = useStore(ui, (state) => state.route);
  const agent = useWorld((world) =>
    route.screen === 'agent' ? world.agents.find((each) => each.id === route.agent) : undefined,
  );
  return <header className="topbar under-corner">{agent ? <AgentGit agent={agent} /> : null}</header>;
}

function AgentGit({ agent }: { agent: Agent }) {
  const source = useSource();
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const machine = useWorld((world) =>
    agent.machine && agent.machine !== 'this' ? world.machines.find((each) => each.id === agent.machine)?.name : null,
  );
  const asking = useStore(pullRequestAsked, (asked) => asked === agent.id);
  const repository = workspace ? workspace.repository : undefined;
  const own = workspace?.branches.find((each) => !each.remote);
  const ahead = own?.upstream ? own.ahead : (workspace?.unpushed ?? 0);
  const behind = own?.behind ?? 0;
  const changed = workspace?.changes.length ?? 0;

  return (
    <>
      {agent.mounts && workspace?.held?.length ? (
        <RepositoryPicker agent={agent} every />
      ) : machine ? (
        <span className="chip tb-project" data-tip={`${agent.folder} on ${machine}`}>
          <Icon name="machines" size="sm" />
          <span className="clip">{`${machine} · ${folderName(agent.folder)}`}</span>
        </span>
      ) : (
        <button
          type="button"
          className="chip tb-project"
          aria-label={`Works in ${agent.folder}. Show it in Finder`}
          data-tip={`${homely(agent.folder)} · Show in Finder`}
          onClick={() => source.showFolder?.(agent.id)}
        >
          <Icon name="folder" size="sm" />
          {folderName(agent.folder)}
        </button>
      )}
      {repository === null ? (
        <span className="chip tb-none" data-tip="Its folder isn’t in a git repository">
          <Icon name="branch" size="sm" />
          Not a git repository
        </span>
      ) : repository === undefined ? null : agent.guest ? (
        <span className="chip tb-none">
          <Icon name="branch" size="sm" />
          <span className="mono clip">{agent.branch}</span>
        </span>
      ) : (
        <>
          <BranchMenu agent={agent} />
          <span className="tb-sep" />
          <IconButton icon="fetch" label="Fetch from the remotes" onClick={() => source.fetchGit(agent.id)} />
          <Counted count={behind}>
            <IconButton
              icon="pull"
              label={behind ? `Pull ${behind} commit${behind === 1 ? '' : 's'}` : 'Pull'}
              onClick={() => source.pullGit(agent.id)}
            />
          </Counted>
          <Counted count={ahead}>
            <IconButton
              icon="push"
              label={ahead ? `Push ${ahead} commit${ahead === 1 ? '' : 's'}` : 'Push'}
              onClick={() => source.pushGit(agent.id)}
            />
          </Counted>
          <CommitButton agent={agent} changed={changed} />
          {agent.mounts ? null : <WorktreesMenu agent={agent} />}
          {workspace?.worktree ? <OwnWorktree agent={agent} worktree={workspace.worktree} key={agent.id} /> : null}
          <span className="grow" />
          <Button kind="sec" small icon="pr" onClick={() => askPullRequest(agent.id)}>
            Open PR
          </Button>
          <PullRequestSheet agent={agent} open={asking} close={() => pullRequestAsked.set(null)} />
        </>
      )}
    </>
  );
}

const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;

function OwnWorktree({ agent, worktree }: { agent: Agent; worktree: WorktreeState }) {
  const source = useSource();
  const [going, setGoing] = useState(false);
  const { branch, base, ahead, behind, conflicts, method } = worktree;
  const run = (work: Promise<WorktreeOutcome>, words: Record<Exclude<WorktreeOutcome, 'refused'>, string>) => {
    setGoing(true);
    void work.then((how) => {
      setGoing(false);
      if (how !== 'refused') toast(words[how]);
    });
  };
  const update = () =>
    run(source.updateWorktree(agent.id), {
      done: `Brought ${base} into ${branch}.`,
      nothing: `${branch} already has everything in ${base}.`,
      conflicts: `${base} conflicts with ${branch}. Resolve it in the worktree, then commit.`,
    });
  const land = () =>
    run(source.landWorktree(agent.id), {
      done: `Landed ${branch} on ${base}.`,
      nothing: `${base} already has everything in ${branch}.`,
      conflicts: `${branch} conflicts with ${base}, so nothing landed. Update it and resolve the conflicts first.`,
    });
  return (
    <>
      {conflicts.length ? (
        <button
          type="button"
          className="chip tb-conflicts"
          data-tip={conflicts.join(', ')}
          onClick={() => showTab(agent.id, 'changes')}
        >
          <Icon name="merge" size="sm" />
          {`${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`}
        </button>
      ) : null}
      {behind > 0 && !conflicts.length ? (
        <Button
          kind="sec"
          small
          disabled={going}
          data-tip={`Bring ${commits(behind)} from ${base} into ${branch}`}
          onClick={update}
        >
          Update
        </Button>
      ) : null}
      {landable(worktree) ? (
        <Button
          kind="sec"
          small
          disabled={going}
          data-tip={`Land ${commits(ahead)} on ${base}${method === 'squash' ? ', as one' : ''}`}
          onClick={land}
        >
          Land
        </Button>
      ) : null}
    </>
  );
}

function Counted({ count, children }: { count: number; children: ReactNode }) {
  return (
    <span className="tb-counted">
      {children}
      {count > 0 ? <i className="tb-count">{count > 99 ? '99+' : count}</i> : null}
    </span>
  );
}

function usePopover(open: boolean, setOpen: (open: boolean) => void) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, [setOpen]);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && button.current) placeBy(node, button.current);
  }, [open]);
  return { button, list };
}

function CommitButton({ agent, changed }: { agent: Agent; changed: number }) {
  const source = useSource();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const { button, list } = usePopover(open, setOpen);
  const id = useId();
  const commit = () => {
    if (!message.trim() || !changed) return;
    source.commit(agent.id, message.trim());
    setMessage('');
    setOpen(false);
  };
  return (
    <>
      <span className="tb-counted">
        <button
          ref={button}
          type="button"
          className={cx('ib', open && 'open')}
          aria-label={changed ? `Commit ${changed} changed file${changed === 1 ? '' : 's'}` : 'Commit'}
          data-tip={changed ? `Commit ${changed} changed file${changed === 1 ? '' : 's'}` : 'Nothing to commit'}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <Icon name="commit" />
        </button>
        {changed > 0 ? <i className="tb-count">{changed > 99 ? '99+' : changed}</i> : null}
      </span>
      <div className="menu picks tb-pop tb-commit" id={id} ref={list} popover="auto">
        {open ? (
          changed ? (
            <>
              <textarea
                className="field"
                rows={3}
                autoFocus
                value={message}
                placeholder="What changed"
                aria-label="Commit message"
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    commit();
                  }
                }}
              />
              <div className="tb-pop-foot">
                <small>{`${changed} file${changed === 1 ? '' : 's'}, all of them`}</small>
                <Button kind="pri" small disabled={!message.trim()} onClick={commit}>
                  Commit
                </Button>
              </div>
            </>
          ) : (
            <p className="tb-empty">Nothing changed, so there’s nothing to commit.</p>
          )
        ) : null}
      </div>
    </>
  );
}

function WorktreeFacts({ facts }: { facts: { words: string; warn?: boolean }[] }) {
  if (!facts.length) return null;
  return (
    <small className="tb-tree-facts clip" data-tip={facts.map((fact) => fact.words).join(' · ')}>
      {facts.map((fact) => (
        <span key={fact.words} className={cx(fact.warn && 'warn')}>
          {fact.words}
        </span>
      ))}
    </small>
  );
}

function WorktreesMenu({ agent }: { agent: Agent }) {
  const source = useSource();
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const [open, setOpen] = useState(false);
  const {
    value,
    change: setFound,
    again,
  } = useKept<GitWorktree[] | null>(open ? `worktrees\n${agent.id}` : null, () => source.worktrees(agent.id));
  const found = value ?? null;
  const sizes = useWorktreeSizes();
  const now = useNow();
  const [text, setText] = useState('');
  const [making, setMaking] = useState(false);
  const [name, setName] = useState('');
  const [asking, setAsking] = useState<{ one: string } | { finished: GitWorktree[] } | null>(null);
  const [going, setGoing] = useState<number | null>(null);
  const { button, list } = usePopover(open, setOpen);
  const id = useId();
  const here = agent.machine === 'this' || !agent.machine;
  const current = workspace?.branches.find((each) => !each.remote)?.name ?? '';
  const taken = (workspace?.branches ?? []).filter((each) => !each.remote).map((each) => each.name);

  useEffect(() => {
    if (!open) return;
    setText('');
    setMaking(false);
    setAsking(null);
  }, [open]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again as what it shows changes
  useLayoutEffect(() => {
    if (open && list.current && button.current) placeBy(list.current, button.current);
  }, [asking]);
  useEffect(() => {
    if (!open || !found) return;
    const measured = found.filter((each) => removable(each) && !each.gone).map((each) => each.path);
    measureWorktrees(source, agent.id, measured);
  }, [open, found, source, agent.id]);

  const shown = (found ?? []).filter((each) => {
    const words = text.trim().toLowerCase();
    return !words || `${each.branch ?? ''} ${each.path}`.toLowerCase().includes(words);
  });
  const problem = name.trim() ? branchNameProblem(name, []) : null;
  const make = async () => {
    const branch = name.trim();
    if (!branch || problem) return;
    const made = await source.addWorktree(agent.id, branch, taken.includes(branch) ? '' : current);
    if (!made) return;
    setFound(made);
    setMaking(false);
    setName('');
    toast(`Made a worktree on ${branch}`);
  };
  const asked = asking && 'one' in asking ? (found?.find((each) => each.path === asking.one) ?? null) : null;
  const sweep =
    asking && 'finished' in asking
      ? asking.finished.filter(
          (each) => going !== null || found?.some((now) => now.path === each.path && finished(now)),
        )
      : [];
  const done = (found ?? []).filter(finished);
  const doneSize = sizeOf(done, sizes);

  const remove = async (each: GitWorktree, uncommitted?: UncommittedWork) => {
    setGoing(0);
    const left = await source.removeWorktree(agent.id, each.path, uncommitted);
    setGoing(null);
    if (!left) {
      void again();
      return;
    }
    forgetWorktreeSize(each.path);
    setFound(left);
    setAsking(null);
    toast(each.gone ? 'Forgot the worktree' : `Removed the worktree${each.branch ? ` on ${each.branch}` : ''}`);
  };
  const removeFinished = async () => {
    const freed = sizeOf(sweep, sizes);
    let gone = 0;
    for (const each of sweep) {
      setGoing(gone);
      const left = await source.removeWorktree(agent.id, each.path);
      if (!left) break;
      forgetWorktreeSize(each.path);
      setFound(left);
      gone += 1;
    }
    setGoing(null);
    setAsking(null);
    if (gone === sweep.length && freed.whole && freed.words) toast(`Removed ${gone} worktrees, freeing ${freed.words}`);
    else if (gone) toast(gone === 1 ? 'Removed 1 worktree' : `Removed ${gone} worktrees`);
    void again();
  };
  const openAgent = (id: string) => {
    setOpen(false);
    go({ screen: 'agent', agent: id });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={cx('ib', open && 'open')}
        aria-label="Worktrees"
        data-tip="Worktrees"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Icon name="worktree" />
      </button>
      <div className="menu picks tb-pop tb-trees" id={id} ref={list} popover="auto">
        {!open ? null : asked ? (
          <RemoveWorktree
            each={asked}
            bytes={sizes[asked.path]}
            busy={going !== null}
            remove={(uncommitted) => void remove(asked, uncommitted)}
            back={() => setAsking(null)}
            open={openAgent}
          />
        ) : asking && 'finished' in asking ? (
          <RemoveFinished
            all={sweep}
            sizes={sizes}
            going={going}
            remove={() => void removeFinished()}
            back={() => setAsking(null)}
          />
        ) : (
          <>
            <div className="picks-search">
              <Icon name="search" size="sm" />
              <input
                type="text"
                spellCheck={false}
                autoFocus
                value={text}
                placeholder="Find a worktree"
                aria-label="Find a worktree"
                onChange={(event) => setText(event.target.value)}
              />
            </div>
            <div className="tb-list" role="list">
              {found === null ? (
                <p className="tb-empty">Reading the worktrees…</p>
              ) : shown.length ? (
                shown.map((each) => (
                  <div key={each.path} className="tb-tree" role="listitem">
                    <Icon name={each.main ? 'folder' : 'worktree'} size="sm" />
                    <span className="tb-tree-text">
                      <span className="tb-tree-name">
                        <b className="clip">{each.branch ?? 'No branch'}</b>
                        {each.here ? <span className="tb-tag">This agent</span> : null}
                        {each.main && !each.here ? <span className="tb-tag">Main</span> : null}
                        {each.locked ? <span className="tb-tag">Locked</span> : null}
                      </span>
                      <small className="clip" data-tip={each.path}>
                        {homely(each.path)}
                      </small>
                      <WorktreeFacts
                        facts={factsOf(each, agent.id, removable(each) ? sizes[each.path] : undefined, now)}
                      />
                    </span>
                    <span className="tb-tree-acts">
                      {here ? (
                        <IconButton
                          icon="open"
                          small
                          label="Show in Finder"
                          onClick={() => source.showPath?.(agent.id, each.path)}
                        />
                      ) : null}
                      {!removable(each) ? null : each.gone ? (
                        <IconButton
                          icon="x"
                          small
                          label="Forget it: its folder is gone"
                          onClick={() => void remove(each)}
                        />
                      ) : (
                        <IconButton
                          icon="x"
                          small
                          label={workingIn(each).length ? 'An agent works here' : 'Remove this worktree'}
                          onClick={() => setAsking({ one: each.path })}
                        />
                      )}
                    </span>
                  </div>
                ))
              ) : (
                <p className="tb-empty">{text.trim() ? 'No worktree matches.' : 'No worktrees.'}</p>
              )}
            </div>
            {making ? (
              <div className="tb-make">
                <input
                  className="field"
                  autoFocus
                  value={name}
                  placeholder="Its branch"
                  aria-label="The new worktree's branch"
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void make();
                  }}
                />
                <small className={cx(problem && 'bad')}>
                  {problem ??
                    (taken.includes(name.trim())
                      ? `Checks out ${name.trim()}`
                      : `A new branch, from ${current || 'the current one'}`)}
                </small>
                <div className="tb-pop-foot">
                  <Button kind="quiet" small onClick={() => setMaking(false)}>
                    Cancel
                  </Button>
                  <Button kind="pri" small disabled={!name.trim() || !!problem} onClick={() => void make()}>
                    Make worktree
                  </Button>
                </div>
              </div>
            ) : (
              <div className="tb-foot">
                <button type="button" className="mi" onClick={() => setMaking(true)}>
                  <Icon name="plus" size="sm" />
                  <span className="grow">New worktree</span>
                </button>
                {done.length ? (
                  <button
                    type="button"
                    className="mi"
                    data-tip="Everything in them is committed and nobody works there"
                    onClick={() => setAsking({ finished: done })}
                  >
                    <Icon name="x" size="sm" />
                    <span className="grow">
                      {done.length === 1 ? 'Remove the finished one' : `Remove the ${done.length} finished ones`}
                    </span>
                    {doneSize.words ? <small>{doneSize.words}</small> : null}
                  </button>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function PullRequestSheet({ agent, open, close }: { agent: Agent; open: boolean; close: () => void }) {
  return (
    <Sheet open={open} label="Open a pull request" className="compose" close={close}>
      {open ? <PullRequestForm agent={agent} close={close} /> : null}
    </Sheet>
  );
}

function PullRequestForm({ agent, close }: { agent: Agent; close: () => void }) {
  const source = useSource();
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const branches = workspace?.branches ?? [];
  const local = branches.filter((each) => !each.remote).map((each) => each.name);
  const everyone = [...new Set(branches.map((each) => each.name.replace(/^origin\//, '')))];
  const current = local[0] ?? '';
  const main =
    ['main', 'master', 'trunk'].find((each) => everyone.includes(each)) ??
    everyone.find((each) => each !== current) ??
    '';
  const [head, setHead] = useState(current);
  const [base, setBase] = useState(main);
  const [title, setTitle] = useState(() => workspace?.commits?.[0]?.subject ?? current);
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const ready =
    useKept<'ready' | 'missing' | 'signed-out' | null>(`pull-requests-ready\n${agent.id}`, () =>
      source.pullRequestsReady(agent.id),
    ).value ?? null;
  const [opening, setOpening] = useState(false);

  const same = head === base;
  const can = ready === 'ready' && !!head && !!base && !same && !!title.trim() && !opening;
  const openIt = async () => {
    if (!can) return;
    setOpening(true);
    try {
      const made = await source.openPullRequest(agent.id, { head, base, title: title.trim(), body, draft });
      toast(made.existed ? 'A pull request was open already. Opening it.' : 'Pull request opened');
      if (made.url) source.browser?.outside(made.url);
      close();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The pull request didn’t open. Try again in a moment.');
    } finally {
      setOpening(false);
    }
  };
  const pick = (names: string[]) => names.map((each) => ({ id: each, name: each }));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the sheet's keys, from the fields inside it, bubble here
    <div
      className="sheet-in compose-in"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void openIt();
        }
      }}
    >
      <header className="compose-head">
        <input
          className="compose-name"
          type="text"
          value={title}
          placeholder="Pull request title"
          aria-label="Its title"
          onChange={(event) => setTitle(event.target.value)}
        />
      </header>
      <textarea
        className="compose-text"
        rows={4}
        // biome-ignore lint/a11y/noAutofocus: a sheet opened on purpose: the keyboard goes where its typing goes
        autoFocus
        value={body}
        placeholder="What it does, and why. Leave it empty for none."
        aria-label="Its description"
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="tools compose-tools">
        <span className="kv-in">
          <Picker
            label="The branch asked to be merged"
            value={head || null}
            icon="branch"
            {...(local.length > 8 ? { search: 'Find a branch' } : {})}
            options={pick(local)}
            onPick={setHead}
          />
          <Icon name="right" size="sm" />
          <Picker
            label="The branch it goes into"
            value={base || null}
            icon="branch"
            {...(everyone.length > 8 ? { search: 'Find a branch' } : {})}
            options={pick(everyone)}
            onPick={setBase}
          />
        </span>
        <button
          type="button"
          className={cx('chip pick', draft && 'on')}
          aria-pressed={draft}
          data-tip="Opened as a draft: not ready for review yet"
          onClick={() => setDraft(!draft)}
        >
          <Icon name="edit" size="sm" />
          Draft
        </button>
        <span className="grow" />
        <button
          type="button"
          className="send"
          aria-label={opening ? 'Opening' : 'Open the pull request'}
          data-tip={opening ? 'Opening' : 'Open the pull request'}
          disabled={!can}
          onClick={() => void openIt()}
        >
          <Icon name="return" />
        </button>
      </div>
      {ready !== 'ready' || same ? (
        <div className="compose-more">
          {ready === null ? <small>Looking for the GitHub CLI…</small> : null}
          {ready === 'missing' ? (
            <small className="bad">
              Opening a pull request needs the GitHub CLI on this computer. Install it with <code>brew install gh</code>
              , then sign in with <code>gh auth login</code>.
            </small>
          ) : null}
          {ready === 'signed-out' ? (
            <small className="bad">
              The GitHub CLI isn’t signed in. Run <code>gh auth login</code> in a terminal, then try again.
            </small>
          ) : null}
          {same ? <small className="bad">Pick two different branches.</small> : null}
        </div>
      ) : null}
    </div>
  );
}
