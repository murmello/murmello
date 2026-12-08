import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';
import { Button, cx, Face, Icon } from '../kit.tsx';
import { ago } from '../lib/time.ts';
import { words as fileWords } from '../model/files-model.ts';
import type { GitWorktree, UncommittedWork, WorktreeAgent } from '../model/types.ts';
import { useWorld } from '../world.tsx';

/**
 * What the worktrees menu says about a worktree before it goes: what it holds, who works in it, and the step that
 * asks once more, for one worktree or for every finished one at once. Removing a worktree deletes its folder and
 * keeps its branch, so what can be lost is what the branch doesn't hold: files not committed, and commits made on no
 * branch.
 */

/** A path as the person reads it: their home as `~`. */
export const homely = (path: string) => path.replace(/^\/Users\/[^/]+/, '~');

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
/** Names as a sentence lists them: "a", "a and b", "a, b and c". */
const listed = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The agents that haven't ended and work in it: it stays while they do. */
export const workingIn = (each: GitWorktree): WorktreeAgent[] => each.agents.filter((agent) => !agent.ended);

/** Whether it may be asked to go at all: never the main folder nor the asking agent's own. */
export const removable = (each: GitWorktree) => !each.main && !each.here;

/**
 * Finished: nothing would be lost with its folder and nobody is there. Everything in it is committed, what it
 * committed is on a branch, and no agent that hasn't ended and no program works in it. Only what the engine said
 * counts: one it said nothing about isn't known to be finished.
 */
export const finished = (each: GitWorktree) =>
  removable(each) &&
  !each.locked &&
  !each.gone &&
  each.uncommitted === 0 &&
  each.loose === 0 &&
  workingIn(each).length === 0 &&
  each.programs.length === 0;

/** What worktrees take together, in words, and whether every one of them was measured. */
export function sizeOf(all: GitWorktree[], sizes: Record<string, number>): { words: string; whole: boolean } {
  const known = all.flatMap((each) => (each.path in sizes ? [sizes[each.path] ?? 0] : []));
  const bytes = known.reduce((sum, each) => sum + each, 0);
  return { words: known.length ? fileWords.size(bytes) : '', whole: known.length === all.length };
}

/** What a row says a worktree holds, a few words a fact; one that could be lost is marked. */
export function factsOf(
  each: GitWorktree,
  asking: string,
  bytes: number | undefined,
  now: number,
): { words: string; warn?: boolean }[] {
  const facts: { words: string; warn?: boolean }[] = [];
  if (each.gone) return [{ words: 'Its folder is gone', warn: true }];
  const others = each.agents.filter((agent) => agent.id !== asking);
  const working = others.filter((agent) => !agent.ended);
  const names = (agents: WorktreeAgent[]) =>
    agents.length > 2 ? `${agents[0]?.name} and ${agents.length - 1} more` : listed(agents.map((agent) => agent.name));
  if (working.length) facts.push({ words: `${names(working)} ${working.length === 1 ? 'works' : 'work'} here` });
  else if (others.length) facts.push({ words: `${names(others)}, archived, worked here` });
  else if (each.programs.length && !each.here) facts.push({ words: `${each.programs.slice(0, 2).join(', ')} running` });
  if (each.uncommitted) facts.push({ words: `${each.uncommitted} not committed`, warn: true });
  else if (each.uncommitted === 0) facts.push({ words: 'All committed' });
  if (each.loose) facts.push({ words: `${counted(each.loose, 'commit')} on no branch`, warn: true });
  else if (each.ahead && !each.main) facts.push({ words: `${each.ahead} not merged` });
  if (each.committedAt !== null) {
    const when = ago(each.committedAt, now);
    facts.push({ words: when === 'Now' ? 'Just now' : `${when} ago` });
  }
  if (bytes !== undefined) facts.push({ words: fileWords.size(bytes) });
  return facts;
}

/** One file that isn't committed, from git's status line for it: two letters, a space, the file. */
function changedFile(line: string): { file: string; how: string } {
  const code = line.slice(0, 2);
  const how = code === '??' ? 'New' : code.includes('D') ? 'Deleted' : code.includes('R') ? 'Renamed' : 'Changed';
  return { file: line.slice(3), how: code.includes('A') ? 'New' : how };
}

/** An agent named in the step: its face and name, a press away from its page. */
function Who({ agent, open }: { agent: WorktreeAgent; open: (agent: string) => void }) {
  const face = useWorld(
    (world) =>
      world.agents.find((each) => each.id === agent.id)?.face ?? world.ended.find((each) => each.id === agent.id)?.face,
  );
  return (
    <button type="button" className="tb-who" data-tip={`Open ${agent.name}`} onClick={() => open(agent.id)}>
      {face ? <Face tint={face} size="xs" asleep={agent.ended} /> : null}
      <span className="clip">{agent.name}</span>
    </button>
  );
}

/** The step's frame: its question, what it says, and its buttons at the foot. Escape goes back to the list rather
 *  than closing the menu. */
function Step({ ask, back, children, foot }: { ask: string; back: () => void; children: ReactNode; foot: ReactNode }) {
  const id = useId();
  const keyed = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    back();
  };
  return (
    <div className="tb-sure" role="group" aria-labelledby={id} onKeyDown={keyed}>
      <h3 className="tb-sure-ask" id={id}>
        {ask}
      </h3>
      {children}
      <div className="tb-pop-foot">{foot}</div>
    </div>
  );
}

/**
 * Asked before one worktree goes: what goes and what stays, what in it isn't committed and what to do about that
 * (commit it to its branch first, or let it go with the folder), and who works there. One an agent that hasn't ended
 * works in can't go; neither can a locked one.
 */
export function RemoveWorktree({
  each,
  bytes,
  busy,
  remove,
  back,
  open,
}: {
  each: GitWorktree;
  bytes: number | undefined;
  busy: boolean;
  remove: (uncommitted?: UncommittedWork) => void;
  back: () => void;
  open: (agent: string) => void;
}) {
  const [message, setMessage] = useState('Work in progress');
  const working = workingIn(each);
  const ended = each.agents.filter((agent) => agent.ended);
  const uncommitted = each.uncommitted ?? 0;
  const stays = working.length ? 'agents' : each.locked ? 'locked' : null;
  const commits = !!each.branch && uncommitted > 0;
  const more = uncommitted - Math.min(each.changed.length, 6);

  const keeps = each.branch ? (
    <>
      The branch <b>{each.branch}</b> stays
      {each.ahead
        ? `, with its ${counted(each.ahead, 'commit')} that ${each.ahead === 1 ? 'isn’t' : 'aren’t'} in the default branch yet.`
        : each.ahead === 0
          ? '. Its commits are all in the default branch already.'
          : ', with its commits.'}
    </>
  ) : each.loose ? (
    <span className="warn">
      It is on no branch: {counted(each.loose, 'commit')} that no branch has {each.loose === 1 ? 'goes' : 'go'} with it.
    </span>
  ) : (
    'It is on no branch, and holds no commit that a branch lacks.'
  );

  return (
    <Step
      ask="Remove this worktree?"
      back={back}
      foot={
        stays ? (
          <Button kind="sec" small autoFocus onClick={back}>
            Back
          </Button>
        ) : (
          <>
            <Button kind="quiet" small autoFocus={!commits} disabled={busy} onClick={back}>
              Cancel
            </Button>
            {uncommitted > 0 ? (
              <Button kind="sec" small className="danger" disabled={busy} onClick={() => remove('discard')}>
                Discard and remove
              </Button>
            ) : (
              <Button kind="sec" small className="danger" disabled={busy} onClick={() => remove()}>
                {busy ? 'Removing…' : 'Remove worktree'}
              </Button>
            )}
            {commits ? (
              <Button
                kind="pri"
                small
                disabled={busy || !message.trim()}
                onClick={() => remove({ commit: message.trim() })}
              >
                {busy ? 'Removing…' : 'Commit and remove'}
              </Button>
            ) : null}
          </>
        )
      }
    >
      <div className="tb-sure-what">
        <Icon name="worktree" size="sm" />
        <span className="tb-tree-text">
          <b className="clip">{each.branch ?? 'No branch'}</b>
          <small className="clip" data-tip={each.path}>
            {homely(each.path)}
          </small>
        </span>
      </div>
      <ul className="tb-sure-facts">
        <li>Its folder is deleted{bytes === undefined ? '' : `, freeing ${fileWords.size(bytes)}`}.</li>
        <li>{keeps}</li>
      </ul>
      {working.length ? (
        <div className="tb-sure-note stop">
          <span>
            {working.length === 1 ? 'An agent works here. End it first:' : 'Agents work here. End them first:'}
          </span>
          <span className="tb-whos">
            {working.map((agent) => (
              <Who key={agent.id} agent={agent} open={open} />
            ))}
          </span>
        </div>
      ) : null}
      {!working.length && each.locked ? (
        <p className="tb-sure-note stop">It is locked, so git keeps it. Unlock it with git worktree unlock first.</p>
      ) : null}
      {!stays && uncommitted > 0 ? (
        <div className="tb-sure-note">
          <b className="warn">
            {counted(uncommitted, 'file')} {uncommitted === 1 ? 'isn’t' : 'aren’t'} committed
          </b>
          <ul className="tb-sure-files">
            {each.changed.slice(0, 6).map((line) => {
              const { file, how } = changedFile(line);
              return (
                <li key={line}>
                  <span className="clip" data-tip={file}>
                    {file}
                  </span>
                  <small>{how}</small>
                </li>
              );
            })}
          </ul>
          {more > 0 ? <small>and {more} more</small> : null}
          {commits ? (
            <input
              className="field"
              // biome-ignore lint/a11y/noAutofocus: the step was opened on purpose: the keyboard goes to what it asks
              autoFocus
              value={message}
              spellCheck={false}
              placeholder="A message for the commit"
              aria-label="The commit’s message"
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && message.trim() && !busy) remove({ commit: message.trim() });
              }}
            />
          ) : (
            <small>It is on no branch, so they can’t be committed first.</small>
          )}
        </div>
      ) : null}
      {!stays && ended.length ? (
        <div className="tb-sure-note">
          <span>
            {ended.length === 1
              ? 'An archived agent worked here. Started again, it would find its folder gone:'
              : 'Archived agents worked here. Started again, they would find their folder gone:'}
          </span>
          <span className="tb-whos">
            {ended.map((agent) => (
              <Who key={agent.id} agent={agent} open={open} />
            ))}
          </span>
        </div>
      ) : null}
      {!stays && each.programs.length ? (
        <p className="tb-sure-note">
          {listed(each.programs)} {each.programs.length === 1 ? 'is' : 'are'} running in it, and would lose the folder.
        </p>
      ) : null}
    </Step>
  );
}

/**
 * Asked before every finished worktree goes at once, to free the room their folders take: which they are and what
 * each takes. While they go, how far along it is.
 */
export function RemoveFinished({
  all,
  sizes,
  going,
  remove,
  back,
}: {
  all: GitWorktree[];
  sizes: Record<string, number>;
  going: number | null;
  remove: () => void;
  back: () => void;
}) {
  const total = sizeOf(all, sizes);
  const busy = going !== null;
  return (
    <Step
      ask={all.length === 1 ? 'Remove the finished worktree?' : `Remove ${all.length} finished worktrees?`}
      back={back}
      foot={
        <>
          {total.words ? <small>{total.whole ? `Frees ${total.words}` : `Frees over ${total.words}`}</small> : null}
          <Button kind="quiet" small autoFocus disabled={busy} onClick={back}>
            Cancel
          </Button>
          <Button kind="sec" small className="danger" disabled={busy || !all.length} onClick={remove}>
            {busy
              ? `Removing ${Math.min(going + 1, all.length)} of ${all.length}…`
              : all.length === 1
                ? 'Remove it'
                : `Remove all ${all.length}`}
          </Button>
        </>
      }
    >
      <p className="tb-sure-lede">
        Everything in {all.length === 1 ? 'it' : 'them'} is committed and nobody works there.{' '}
        {all.length === 1
          ? 'Its folder is deleted; its branch stays.'
          : 'Their folders are deleted; their branches stay.'}
      </p>
      <ul className="tb-sure-files all">
        {all.map((each, index) => (
          <li key={each.path} className={cx(busy && index < going && 'gone')}>
            <span className="clip" data-tip={each.path}>
              {each.branch ?? homely(each.path)}
            </span>
            <small>{each.path in sizes ? fileWords.size(sizes[each.path]) : ''}</small>
          </li>
        ))}
      </ul>
    </Step>
  );
}
