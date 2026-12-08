import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, cx, Empty, Icon, IconButton, Tool } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { usesCommandKey } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { PATH } from '../model/changes-find.ts';
import { changesView } from '../model/changes-view.ts';
import { revealFile } from '../model/reveal.ts';
import {
  clearReview,
  inOrder,
  isOn,
  keepComment,
  type LineComment,
  lineWords,
  removeComment,
  reviewMessage,
  reviews,
} from '../model/review.ts';
import { useStore } from '../model/store.ts';
import type { Agent, ChangedFile, DiffLine, Workspace } from '../model/types.ts';
import { openFirstFile, showTab, toggleFile } from '../model/ui.ts';
import { type Standing, setViewed, standingOf, viewed, viewKey } from '../model/viewed.ts';
import { useSource } from '../world.tsx';
import { useAskTwice } from './ask-twice.ts';
import { FindBar, marked, useFind } from './ChangesFind.tsx';
import { ChangesMenu } from './ChangesMenu.tsx';
import { ComparePicker } from './ComparePicker.tsx';
import { EditorMenu } from './EditorMenu.tsx';
import { Reload } from './Reload.tsx';

const tags: Record<ChangedFile['status'], { word: string; tone: string }> = {
  new: { word: 'New', tone: 'new' },
  edited: { word: 'Edited', tone: 'ed' },
  deleted: { word: 'Deleted', tone: 'gone' },
};

/** A file's lines as two columns, what was on the left and what is now on the right. A run of lines taken out is
 *  set beside the run put in its place, line for line; a line that did not change stands on both sides. Each side
 *  is the line's place in the file's list, or null where that side has nothing. */
export function sideBySide(lines: DiffLine[]): { left: number | null; right: number | null }[] {
  const rows: { left: number | null; right: number | null }[] = [];
  let at = 0;
  while (at < lines.length) {
    if (lines[at]?.kind === 'same') {
      rows.push({ left: at, right: at });
      at += 1;
      continue;
    }
    const out: number[] = [];
    const put: number[] = [];
    while (lines[at]?.kind === 'minus') out.push(at++);
    while (lines[at]?.kind === 'plus') put.push(at++);
    for (let row = 0; row < Math.max(out.length, put.length); row++)
      rows.push({ left: out[row] ?? null, right: put[row] ?? null });
  }
  return rows;
}

/** A file's lines in the order they are drawn side by side: row by row, what was before what is now. */
const acrossOrder = (file: ChangedFile): number[] =>
  sideBySide(file.lines).flatMap(({ left, right }) =>
    [left, right === left ? null : right].filter((at) => at !== null),
  );

/** A file with more lines than this is not drawn the moment it opens: it says how many changed, and waits to be
 *  asked. */
const LONG = 2000;

/** A part of a file's changes, at the line it begins: git's words for where it is, and putting it back, where a part
 *  can be (`revert`). Putting it back throws away changes that are nowhere else, so it asks once more, in place, each
 *  part for itself. */
function PartHead({
  agent,
  file,
  hunk,
  header,
  revert,
}: {
  agent: Agent;
  file: ChangedFile;
  hunk: number;
  header: string;
  revert: boolean;
}) {
  const source = useSource();
  const reverts = useAskTwice(() => source.revertPart(agent.id, file.path, hunk));
  // Git's header is the lines it spans, then the code it sits in, when git found some.
  const within = header.replace(/^@@[^@]*@@\s*/, '');
  const back = `Put this part of ${file.path} back`;
  return (
    <div className="part">
      <span className="mono clip">{within || header}</span>
      {revert ? (
        <Tool
          icon="undo"
          label={reverts.sure ? `${back}? Press again: its changes can’t be brought back` : back}
          keep={reverts.sure}
          className={cx(reverts.sure && 'danger')}
          onClick={reverts.press}
        >
          {reverts.sure ? 'Revert this part?' : 'Revert this part'}
        </Tool>
      ) : null}
    </div>
  );
}

/** The line a comment is being written on, by its file, kind and number, and the words so far. The pane keeps the
 *  words, not the card they are typed in, so they stay when the agent's work moves the line to another place in its
 *  file's list. */
interface Asking {
  path: string;
  kind: DiffLine['kind'];
  n: number;
  text: string;
}

/** A comment on one line, being written or changed: a small card under the line. Return keeps it with the review's
 *  others (`model/review.ts`), to be sent together; with ⌘ or Ctrl it keeps it and sends them all at once. */
function LineNote({
  line,
  text,
  write,
  changing,
  add,
  close,
}: {
  line: DiffLine;
  text: string;
  write: (text: string) => void;
  /** The line has a comment already, which this changes. */
  changing: boolean;
  add: (sendNow: boolean) => void;
  close: () => void;
}) {
  const empty = !text.trim();
  const field = useRef<HTMLTextAreaElement>(null);
  // A comment opened to be changed takes typing at its end: left alone, the box puts the caret before its first word.
  useEffect(() => {
    const box = field.current;
    box?.setSelectionRange(box.value.length, box.value.length);
  }, []);
  return (
    <div className="note">
      <b>Comment on {lineWords(line)}</b>
      <div className="field">
        <textarea
          ref={field}
          rows={2}
          // biome-ignore lint/a11y/noAutofocus: a sheet or search opened on purpose: the keyboard goes where its typing goes
          autoFocus
          value={text}
          placeholder="What should be different here?"
          aria-label={`What should be different on ${lineWords(line)}`}
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
            // Return with Shift starts a new line of the comment, as the box does by itself.
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!empty) add(event.metaKey || event.ctrlKey);
          }}
        />
      </div>
      <div className="arow">
        <Button kind="pri" small disabled={empty} onClick={() => add(false)}>
          {changing ? 'Save comment' : 'Add comment'}
        </Button>
        <Button kind="quiet" small onClick={close}>
          Cancel
        </Button>
        <span className="grow" />
        <small>{shortcut('↩')} sends now</small>
      </div>
    </div>
  );
}

/** A comment kept on a line, under it: its words, and changing or dropping it. `on` says which line it is on where
 *  the row above it holds two. */
function KeptNote({
  agent,
  comment,
  on,
  edit,
}: {
  agent: Agent;
  comment: LineComment;
  on: string | null;
  edit: () => void;
}) {
  return (
    <div className="note kept" data-comment={comment.id}>
      <p>
        {on ? <small>{on}</small> : null}
        {comment.text}
      </p>
      <Tool icon="edit" label="Change this comment" onClick={edit}>
        Edit
      </Tool>
      <Tool icon="x" label="Remove this comment" onClick={() => removeComment(agent.id, comment.id)}>
        Remove
      </Tool>
    </div>
  );
}

function FileChanges({
  agent,
  file,
  open,
  standing,
  tick,
  comments,
  asking,
  ask,
  write,
  send,
  beside,
  alone,
  revert,
  waits,
  show,
  mark,
}: {
  agent: Agent;
  file: ChangedFile;
  open: boolean;
  /** How the file stands in the view's marks: viewed, changed since it was, or neither. */
  standing: Standing;
  /** Ticks the file off as viewed, or unticks it. */
  tick: (on: boolean) => void;
  /** The review's comments on this file. */
  comments: LineComment[];
  /** The line of this file a comment is being written on, and its words so far. */
  asking: Asking | null;
  ask: (line: DiffLine | null) => void;
  write: (text: string) => void;
  /** Sends the whole review. */
  send: () => void;
  beside: boolean;
  alone: boolean;
  /** Whether a part of the file can be put back. */
  revert: boolean;
  /** The file is long (`LONG`) and has not been asked for: its lines wait to be. */
  waits: boolean;
  show: () => void;
  /** A text of the file with what find found in it marked: a line's, by its place in the file's list, or the path's
   *  (`PATH`). */
  mark: (text: string, line: number) => ReactNode;
}) {
  const source = useSource();
  const [discarding, setDiscarding] = useState(false);
  const tag = tags[file.status];
  const back = `Put ${file.path} back as ${agent.base || 'the last commit'} has it`;
  // Said once the engine has put it back: it refuses while the agent works, and says so itself then.
  const discard = () => {
    setDiscarding(true);
    void source
      .discard(agent.id, file.path)
      .then((done) => {
        if (done) toast(back);
      })
      .finally(() => setDiscarding(false));
  };
  // Changes not committed are nowhere else: Discard asks once more, in place.
  const discards = useAskTwice(discard);
  /** Shows the file in Files. Changes names a file from the top of its repository and Files from the folder the agent
   *  works in, which is that top unless the agent works in a folder inside the repository. */
  const openInFiles = async () => {
    const top = (await source.worktrees(agent.id).catch(() => null))?.find((each) => each.here)?.path;
    const place = agent.place.replace(/\/+$/, '');
    const under = top && place.startsWith(`${top}/`) ? `${place.slice(top.length + 1)}/` : '';
    if (!file.path.startsWith(under)) return toast(`${file.path} is outside the folder ${agent.name} works in`);
    revealFile(agent.id, file.path.slice(under.length));
  };
  const name = (
    <>
      <Icon name="file" size="sm" />
      <span className="mono clip">{mark(file.path, PATH)}</span>
    </>
  );
  // Each part's head is drawn above the line it begins at.
  const parts = new Map((file.hunks ?? []).map((hunk, place) => [hunk.at, { place, header: hunk.header }]));
  const head = (at: number | null) => {
    const part = at === null ? undefined : parts.get(at);
    // Keyed by where git says the part is: one the agent's work has changed meanwhile is another part, and no longer asks.
    return part ? (
      <PartHead
        agent={agent}
        file={file}
        hunk={part.place}
        header={part.header}
        revert={revert}
        key={`${part.place} ${part.header}`}
      />
    ) : null;
  };
  // A file's lines are drawn from the first time it is opened, and stay while its row eases shut.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  // Each comment by the line it is on, found as the lines are drawn; a file with none looks nothing up.
  const noted = new Map(comments.map((each) => [`${each.kind}${each.n}`, each]));
  const noteOn = (line: DiffLine) => (noted.size ? noted.get(`${line.kind}${line.n}`) : undefined);
  const asked = (line: DiffLine) => asking !== null && asking.kind === line.kind && asking.n === line.n;
  /** A line's classes: its kind, that a comment is being written on it, that one is kept on it. */
  const looks = (line: DiffLine) =>
    cx(line.kind === 'plus' && 'plus', line.kind === 'minus' && 'minus', asked(line) && 'at', noteOn(line) && 'noted');
  const says = (line: DiffLine) => `Line ${line.n}: ${noteOn(line) ? 'change your comment' : 'comment on it'}`;
  /** What stands under a line: the comment being written on it, else the one kept on it. `two` is for a row that
   *  holds two lines, where a kept comment says which it is on. */
  const under = (line: DiffLine, two: boolean) => {
    const kept = noteOn(line);
    if (asking && asked(line))
      return (
        <LineNote
          line={line}
          text={asking.text}
          write={write}
          changing={!!kept}
          add={(sendNow) => {
            keepComment(agent.id, file.path, line, asking.text);
            ask(null);
            if (sendNow) send();
          }}
          close={() => ask(null)}
        />
      );
    return kept ? (
      <KeptNote agent={agent} comment={kept} on={two ? `On ${lineWords(kept)}` : null} edit={() => ask(line)} />
    ) : null;
  };
  return (
    <section
      className={cx('fx', open && 'open', file.cut && 'cut', standing === 'viewed' && 'viewed')}
      aria-label={file.path}
    >
      <div className="fh">
        {file.cut ? (
          <div className="ft">
            {name}
            <span className="toobig" data-tip="Too large to show" data-tip-when-hidden=".long">
              <span className="long">Too large to show</span>
              <span className="short">Too large</span>
            </span>
          </div>
        ) : (
          <button type="button" className="ft" aria-expanded={open} onClick={() => toggleFile(agent.id, file.path)}>
            <Icon name="right" size="sm" className="chev" />
            {name}
          </button>
        )}
        <span className={cx('tag', tag.tone)}>{tag.word}</span>
        {file.added ? <b className="add">+{file.added}</b> : null}
        {file.removed ? <b className="del">&minus;{file.removed}</b> : null}
        {alone ? null : (
          <Tool
            icon="undo"
            label={discards.sure ? `${back}? Press again: its changes can’t be brought back` : back}
            keep={discards.sure}
            className={cx(discards.sure && 'danger')}
            disabled={discarding}
            onClick={discards.press}
          >
            {discards.sure ? 'Discard?' : 'Discard'}
          </Tool>
        )}
        {file.status === 'deleted' ? null : (
          <Tool icon="folder" label="Open this file in Files" onClick={() => void openInFiles()}>
            Open in Files
          </Tool>
        )}
        {standing === 'changed' ? (
          <span className="since" data-tip="Changed since viewed" data-tip-when-hidden=".long">
            <span className="long">Changed since viewed</span>
            <span className="short">Changed</span>
          </span>
        ) : null}
        <button
          type="button"
          role="checkbox"
          className="tb keep seen"
          aria-checked={standing === 'viewed'}
          aria-label="Viewed"
          data-tip="Viewed"
          data-tip-when-hidden=".lbl"
          onClick={() => tick(standing !== 'viewed')}
        >
          <span className="tick">
            <Icon name="check" size="sm" />
          </span>
          <span className="lbl">Viewed</span>
        </button>
      </div>
      <div className="fd-wrap">
        <div
          className={cx('fd diff', beside && 'beside')}
          role="group"
          aria-label={`Changes in ${file.path}`}
          inert={!open}
        >
          {waits ? (
            <div className="waits">
              <span>{(file.added + file.removed).toLocaleString('en-US')} lines changed</span>
              <Button kind="sec" small onClick={show}>
                Show them
              </Button>
            </div>
          ) : drawn && beside ? (
            sideBySide(file.lines).map((row, place) => {
              const cell = (at: number | null, side: string) => {
                const line = at === null ? undefined : file.lines[at];
                return line && at !== null ? (
                  <button
                    type="button"
                    className={cx('dl', side, looks(line))}
                    aria-label={says(line)}
                    onClick={() => ask(asked(line) ? null : line)}
                  >
                    <span className="n">{line.n}</span>
                    <span className="clip">{mark(line.text, at) || ' '}</span>
                  </button>
                ) : (
                  <span className={cx('dl none', side)} />
                );
              };
              const was = row.left === null ? undefined : file.lines[row.left];
              // A line that did not change stands on both sides, and is one line.
              const now = row.right === null || row.right === row.left ? undefined : file.lines[row.right];
              const two = was !== undefined && now !== undefined;
              return (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: a diff's rows in order: a row's place is what it is
                  key={place}
                >
                  {head(
                    row.left !== null && row.right !== null ? Math.min(row.left, row.right) : (row.left ?? row.right),
                  )}
                  <div className="pair">
                    {cell(row.left, 'was')}
                    {cell(row.right, 'now')}
                  </div>
                  {was ? under(was, two) : null}
                  {now ? under(now, two) : null}
                </div>
              );
            })
          ) : drawn ? (
            file.lines.map((line, at) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines in order: a line's place is what it is
                key={at}
              >
                {head(at)}
                <button
                  type="button"
                  className={cx('dl', looks(line))}
                  aria-label={says(line)}
                  onClick={() => ask(asked(line) ? null : line)}
                >
                  <span className="n">{line.n}</span>
                  <span className="sign">{line.kind === 'plus' ? '+' : line.kind === 'minus' ? '−' : ' '}</span>
                  <span>{mark(line.text, at) || ' '}</span>
                </button>
                {under(line, false)}
              </div>
            ))
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** The review so far, along the pane's foot once a comment is kept: how many there are, sending them to the agent as
 *  one message, and throwing them away, which asks once more in place. The count opens the list of them, in order,
 *  each one leading to its file or dropped from there: a comment whose line the changes shown no longer hold is
 *  drawn nowhere else. */
function ReviewBar({
  agent,
  comments,
  held,
  goTo,
  send,
}: {
  agent: Agent;
  /** The review's comments, in the order they are sent. */
  comments: LineComment[];
  /** Those whose line the changes shown still hold, by id. */
  held: Set<number>;
  goTo: (comment: LineComment) => void;
  send: () => void;
}) {
  const [open, setOpen] = useState(false);
  const drops = useAskTwice(() => clearReview(agent.id));
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const count = comments.length;
  const counted = `${count} ${count === 1 ? 'comment' : 'comments'}`;

  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);

  // Placed again whenever a comment is dropped from it: a list that opened over the bar stays on the bar as it shortens.
  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && anchor && count) placeBy(node, anchor);
  }, [open, count]);

  return (
    <div className="abar review">
      <div className="arow">
        <button
          type="button"
          className={cx('tb keep pick', open && 'on')}
          ref={button}
          aria-haspopup="true"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${counted}: list them`}
          onClick={() => setOpen(!open)}
        >
          <Icon name="chat" size="sm" />
          <span>
            {count}
            <span className="lbl"> {count === 1 ? 'comment' : 'comments'}</span>
          </span>
          <Icon name="up" size="sm" />
        </button>
        <Button kind="pri" small onClick={send}>
          <span className="clip">Send to {agent.name}</span>
        </Button>
        <Button kind="quiet" small className={cx(drops.sure && 'danger')} onClick={drops.press}>
          {drops.sure ? `Discard ${counted}?` : 'Discard'}
        </Button>
      </div>
      <div
        className="menu picks review-list"
        id={id}
        ref={list}
        role="group"
        aria-label="The comments in this review"
        popover="auto"
        hidden={!open}
      >
        {open
          ? comments.map((comment) => (
              <div className="rv" key={comment.id}>
                <button
                  type="button"
                  className="mi"
                  onClick={() => {
                    setOpen(false);
                    goTo(comment);
                  }}
                >
                  <span className="grow">
                    <b className="mono clip">{comment.path}</b>
                    <span className="said">
                      <small>{held.has(comment.id) ? lineWords(comment) : 'line no longer shown'}</small>
                      {comment.text}
                    </span>
                  </span>
                </button>
                <IconButton
                  small
                  icon="x"
                  label="Remove this comment"
                  onClick={() => removeComment(agent.id, comment.id)}
                />
              </div>
            ))
          : null}
      </div>
    </div>
  );
}

const none: LineComment[] = [];

/** What the pane says when it has no file to show: that its changes aren't read yet, that they couldn't be, or that
 *  its folder is no repository; and once they are read, each view in its own words, since "no changes yet" is only
 *  true of all of them. `again` offers to read them again; `files` leads to the Files tab. */
function nothingShown(
  agent: Agent,
  workspace: Workspace,
): { title: string; words: string; again?: true; files?: true } {
  if (workspace.changesProblem)
    return { title: 'The changes couldn’t be read', words: workspace.changesProblem, again: true };
  if (workspace.repository === undefined) return { title: 'Reading the changes…', words: '' };
  if (workspace.repository === null)
    return {
      title: 'Not a git repository',
      words: `${agent.name}’s folder isn’t in a git repository, so there are no changes to compare. Its files are in Files.`,
      files: true,
    };
  const kind = workspace.shown?.kind ?? 'all';
  if (kind === 'turn')
    return workspace.turn
      ? { title: 'Nothing changed in the last turn', words: `${agent.name}’s last turn left its files as they were.` }
      : { title: 'No turn to show yet', words: `What ${agent.name} changes in its next turn shows up here.` };
  if (kind === 'uncommitted')
    return {
      title: 'Everything is committed',
      words: `What ${agent.name} changes and hasn’t committed shows up here.`,
    };
  return { title: 'No changes yet', words: `What ${agent.name} edits shows up here, file by file.` };
}

/** How each changed file stands in the marks of the view shown (`model/viewed.ts`), by its path, and ticking one off
 *  or unticking it. The view is what Changes shows, taken as it comes whatever kind of view it is, and the branch it
 *  is compared with, as the picker names it. */
function useViewed(agent: Agent, workspace: Workspace) {
  const files = workspace.changes;
  const view = viewKey(workspace.shown, agent.base || workspace.base || '');
  const marks = useStore(viewed, (all) => all[agent.id]?.views[view]);
  const standing = useMemo(() => new Map(files.map((file) => [file.path, standingOf(marks, file)])), [files, marks]);
  const tick = (path: string, on: boolean) => setViewed(agent.id, view, files, path, on);
  return { standing, tick };
}

/** An agent's review (`model/review.ts`): its comments in the order they are sent, those of them whose line the
 *  changes shown still hold (each is drawn under its line, the rest only in the review's list), and sending them all
 *  as one message. */
function useReview(agent: Agent, files: ChangedFile[]) {
  const source = useSource();
  const kept = useStore(reviews, (all) => all[agent.id]) ?? none;
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const comments = useMemo(() => inOrder(kept, paths), [kept, paths]);
  const held = useMemo(() => {
    const byPath = new Map(files.map((file) => [file.path, file]));
    const drawn = comments.filter((each) => byPath.get(each.path)?.lines.some((line) => isOn(each, each.path, line)));
    return new Set(drawn.map((each) => each.id));
  }, [files, comments]);
  const send = () => {
    // Read as they are now, not as they were drawn: a comment kept by the same press of a key is among them.
    const all = reviews.get()[agent.id] ?? none;
    if (!all.length) return;
    source.send(agent.id, reviewMessage(all, paths));
    clearReview(agent.id);
    toast(all.length === 1 ? `Sent to ${agent.name}` : `Sent ${all.length} comments to ${agent.name}`);
  };
  return { comments, held, send };
}

/** How long a file's row is given to ease open (`.fd-wrap` in `design/app.css`) before what it holds is brought into
 *  view anyway (ms): well past the easing, for a row that never says it has opened. */
const OPENING = 600;

/** Something of a file to bring into view: what `of` finds in the list, else the file's head. `opens` is for what is
 *  among the file's lines, which are drawn first: the file opened when it is folded. */
interface Goal {
  path: string;
  of: string;
  opens: boolean;
}

/** Whether a key press asks for find: F with ⌘ on a Mac or Ctrl elsewhere, and nothing else held (with Shift it is
 *  the search of Files). */
const asksFind = (event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): boolean =>
  event.key.toLowerCase() === 'f' &&
  !event.shiftKey &&
  !event.altKey &&
  (usesCommandKey() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);

const noneAsked: ReadonlySet<string> = new Set();

/** Changes is one list of the changed files. A file opens in place: its changes show right under its row. A file read
 *  is ticked off as viewed, and comments on lines gather into a review that is sent as one message. Its top row holds
 *  what it compares, find, and a menu of the rest: how a diff is drawn is the same for every agent
 *  (`model/changes-view.ts`). */
export function ChangesPane({ agent, workspace, open }: { agent: Agent; workspace: Workspace; open: string[] }) {
  const source = useSource();
  const [asking, setAsking] = useState<Asking | null>(null);
  /** The long files asked for, by path: once asked for, a file is drawn for as long as the pane lives. */
  const [asked, setAsked] = useState(noneAsked);
  const [goal, setGoal] = useState<Goal | null>(null);
  const view = useStore(changesView, (state) => state);
  const pane = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  /** Where the keyboard was when find opened: it goes back there when find closes. */
  const before = useRef<Element | null>(null);
  const files = workspace.changes;
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  // A file too large to show has nothing to open.
  const first = files.find((file) => !file.cut)?.path;
  // Only all of the branch's changes can be put back from here: a commit, a run of them, the last turn, or what isn't
  // committed yet is read alone.
  const alone = (workspace.shown?.kind ?? 'all') !== 'all';
  const { standing, tick } = useViewed(agent, workspace);
  const ticked = files.filter((file) => standing.get(file.path) !== 'none').length;
  const seen = files.filter((file) => standing.get(file.path) === 'viewed').length;
  const { comments, held, send } = useReview(agent, files);
  const find = useFind(files, view.beside ? acrossOrder : undefined);
  const nothing = nothingShown(agent, workspace);

  // The first time an agent's changes are looked at, the first file is open; after that, what the person left open.
  useEffect(() => {
    if (first) openFirstFile(agent.id, first);
  }, [agent.id, first]);
  const reload = () => source.refreshChanges(agent.id);

  /** Asks for something of a file to be brought into view (`Goal`), once the page has drawn it: a long file whose
   *  lines hold it is drawn as if it had been asked for. */
  const bringTo = (path: string, of: string, opens: boolean) => {
    if (opens) setAsked((all) => (all.has(path) ? all : new Set(all).add(path)));
    setGoal({ path, of, opens });
  };

  // What was asked for is brought into view after the page is drawn with it: its file opened when it is folded, then
  // the thing itself, or its file's head when the list does not hold it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each thing asked for, with the files as they are then
  useLayoutEffect(() => {
    if (!goal) return;
    const place = files.findIndex((file) => file.path === goal.path);
    const row = list.current?.children[place];
    const bring = () => {
      const there = list.current?.querySelector(goal.of);
      if (there) there.scrollIntoView({ block: 'center' });
      else row?.scrollIntoView({ block: 'start' });
    };
    if (!goal.opens || files[place]?.cut || open.includes(goal.path)) return bring();
    toggleFile(agent.id, goal.path);
    // A file just opened draws its lines and eases open: what it holds has its place once the row has opened all the
    // way, which the row's own easing says as it ends. The lines' own easings pass through the row and are not it.
    const wrap = row?.querySelector(':scope > .fd-wrap');
    const stop = () => {
      wrap?.removeEventListener('transitionend', opened);
      window.clearTimeout(late);
    };
    const opened = (event?: Event) => {
      if (event && event.target !== wrap) return;
      stop();
      bring();
    };
    const late = window.setTimeout(opened, OPENING);
    wrap?.addEventListener('transitionend', opened);
    return stop;
  }, [goal]);

  /** Brings a comment into view: its card, or its file's head when its line is no longer among the changes shown. A
   *  comment on a file no longer listed has nowhere to lead, and says so. */
  const goTo = (comment: LineComment) =>
    files.some((file) => file.path === comment.path)
      ? bringTo(comment.path, `[data-comment="${comment.id}"]`, true)
      : toast(`${comment.path} is not in the changes shown`);

  const openFind = () => {
    // A list open over the pane is put away: the keyboard is going to find's words.
    for (const up of pane.current?.querySelectorAll<HTMLElement>(':popover-open') ?? []) up.hidePopover();
    if (find.shown) return field.current?.select();
    before.current = document.activeElement;
    find.open();
  };
  const closeFind = () => {
    find.close();
    const back = before.current;
    if (back instanceof HTMLElement) back.focus();
    // What had the keyboard may be gone, or folded away: the pane takes it then, so that it stays in Changes.
    if (document.activeElement !== back) pane.current?.focus();
  };
  /** Find starts from the file at the top of what shows: its place in the list. */
  const topFile = () => {
    const top = list.current?.getBoundingClientRect().top ?? 0;
    return [...(list.current?.children ?? [])].findIndex((row) => row.getBoundingClientRect().bottom > top);
  };
  /** Goes to the place after or before the one find is on. A place in a file's path is its head, which a folded
   *  file shows too. */
  const step = (by: 1 | -1) => {
    const place = find.step(by);
    if (place) bringTo(place.path, 'mark.at', place.line !== PATH);
  };

  return (
    <div
      className="pane p-changes"
      role="tabpanel"
      aria-label="Changes"
      ref={pane}
      tabIndex={-1}
      onKeyDownCapture={(event) => {
        if (!files.length || !asksFind(event)) return;
        // Taken here, on its way down to whatever in the pane has the keyboard, so nothing else acts on it too.
        event.preventDefault();
        event.stopPropagation();
        openFind();
      }}
    >
      <div className="tbar">
        <ComparePicker agent={agent} workspace={workspace} />
        {files.length ? (
          <span className="tstat">
            <span className="tfiles">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
            {ticked ? (
              <span className="tviewed">
                {seen < files.length ? `${seen} of ${files.length} viewed` : seen === 1 ? 'Viewed' : 'All viewed'}
              </span>
            ) : null}
            <b className="add">+{added}</b>
            {removed ? <b className="del">&minus;{removed}</b> : null}
          </span>
        ) : null}
        <span className="grow" />
        {workspace.truncated ? (
          <span
            className="chip"
            data-tip="Files marked “Too large to show” are left out here. Open them in your editor."
          >
            Large diff
          </span>
        ) : null}
        {workspace.changesProblem && files.length ? (
          <span className="chip stale" data-tip={`These are the changes as last read. ${workspace.changesProblem}`}>
            Not up to date
          </span>
        ) : null}
        <Reload read={reload} />
        <IconButton
          icon="search"
          className="tfind"
          label="Find in changes"
          keys={shortcut('F')}
          on={find.shown}
          aria-pressed={find.shown}
          disabled={!files.length}
          onClick={() => (find.shown ? closeFind() : openFind())}
        />
        <ChangesMenu agent={agent} files={files} open={open} find={openFind} />
        <EditorMenu agent={agent} label="Open these files in your editor" watch={workspace.repository} />
      </div>
      {find.shown ? (
        <FindBar
          field={field}
          words={find.words}
          at={find.at}
          count={find.count}
          type={(words) => find.type(words, topFile())}
          step={step}
          close={closeFind}
        />
      ) : null}
      {files.length ? (
        <div className={cx('flist', view.wrap && 'wrap')} ref={list}>
          {files.map((file) => {
            const hits = find.hits.get(file.path);
            return (
              <FileChanges
                key={file.path}
                agent={agent}
                file={file}
                open={!file.cut && open.includes(file.path)}
                standing={standing.get(file.path) ?? 'none'}
                tick={(on) => {
                  tick(file.path, on);
                  // A file ticked off folds away; unticked, it stays as it is.
                  if (on && open.includes(file.path)) toggleFile(agent.id, file.path);
                }}
                comments={comments.length ? comments.filter((each) => each.path === file.path) : none}
                asking={asking?.path === file.path ? asking : null}
                ask={(line) =>
                  setAsking(
                    line && {
                      path: file.path,
                      kind: line.kind,
                      n: line.n,
                      text: comments.find((each) => isOn(each, file.path, line))?.text ?? '',
                    },
                  )
                }
                write={(text) => setAsking((now) => now && { ...now, text })}
                send={send}
                beside={view.beside}
                alone={alone}
                // With changes of spaces left out, a part is not drawn as git would put it back.
                revert={!alone && !view.hideWhitespace}
                waits={file.lines.length > LONG && !asked.has(file.path)}
                show={() => setAsked((all) => new Set(all).add(file.path))}
                mark={(text, line) => marked(text, hits?.get(line), find.at)}
              />
            );
          })}
        </div>
      ) : (
        <Empty
          icon="changes"
          title={nothing.title}
          {...(nothing.again
            ? { actions: [{ words: 'Try again', icon: 'reload', run: () => void reload().catch(() => undefined) }] }
            : nothing.files
              ? { actions: [{ words: 'Open Files', icon: 'folder', run: () => showTab(agent.id, 'files') }] }
              : {})}
        >
          {nothing.words}
        </Empty>
      )}
      {comments.length ? <ReviewBar agent={agent} comments={comments} held={held} goTo={goTo} send={send} /> : null}
    </div>
  );
}
