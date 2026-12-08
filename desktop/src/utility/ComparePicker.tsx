import { type KeyboardEvent, type MouseEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { timeOfDay } from '../lib/time.ts';
import type { Agent, ChangesShown, CommitInfo, Workspace } from '../model/types.ts';
import { useSource } from '../world.tsx';

/** What the chip says for what Changes shows: its words, the quieter ones after them (`against`, the branch all
 *  changes are against: "vs main"), and the few it says where it is narrow. */
function wordsOf(
  shown: ChangesShown,
  against: string,
  commits: CommitInfo[],
): { icon: string; long: string; quiet: string; short: string } {
  if (shown.kind === 'turn') return { icon: 'chat', long: 'Last turn', quiet: '', short: 'Last turn' };
  if (shown.kind === 'uncommitted')
    return { icon: 'edit', long: 'Uncommitted changes', quiet: '', short: 'Uncommitted' };
  if (shown.kind === 'all')
    return { icon: 'branch', long: 'All changes', quiet: against, short: against || 'All changes' };
  const newest = commits.findIndex((commit) => commit.sha === shown.newest);
  const oldest = commits.findIndex((commit) => commit.sha === shown.oldest);
  const one = commits[newest];
  if (shown.newest === shown.oldest) {
    const short = one?.short ?? shown.newest.slice(0, 7);
    return { icon: 'commit', long: one?.subject || short, quiet: '', short };
  }
  // A run with an end that is not among the commits listed can't be counted: it is said by its ends.
  const run =
    newest >= 0 && oldest >= 0
      ? `${oldest - newest + 1} commits`
      : `${commits[oldest]?.short ?? shown.oldest.slice(0, 7)}–${one?.short ?? shown.newest.slice(0, 7)}`;
  return { icon: 'commit', long: run, quiet: '', short: run };
}

/** Why the usual base is the one Changes compares with when the person chose none. */
const usualBecause = {
  'pull-request': 'pull request’s base',
  worktree: 'worktree’s start',
  default: 'default',
};

/** What the menu lists: its own few rows, or the page that one of them opened in their place. */
type Page = 'top' | 'commits' | 'branches';

/**
 * What Changes shows, picked from a few rows of one line each: all the branch's changes, its last turn's, or what isn't
 * committed yet. Two more rows each open a page in the rows' place, since the pane is too narrow for a list beside
 * them: the branch's commits, newest first, and the branches to compare against, with a search. The row shown carries
 * a check.
 *
 * The usual base comes first among the branches and says why it is the usual one; picking it lets go of the person's
 * own choice, so it is followed again when it moves. A commit pressed shows it alone; pressed with Shift, the run of
 * commits from the one shown to it shows as one change. Only a run in a row is offered: commits picked with gaps
 * between would make one change that hides, or half shows, what the commits skipped did.
 */
export function ComparePicker({ agent, workspace }: { agent: Agent; workspace: Workspace }) {
  const source = useSource();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page>('top');
  /** What is typed to find a branch, and the place among the branches found that the keys are on. */
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  /** The page last gone back from: its row takes the keys again. */
  const backFrom = useRef<Page>('top');
  const id = useId();
  const shown = workspace.shown ?? { kind: 'all' };
  const commits = workspace.commits ?? [];
  // The person's own choice, else what the engine compared with when they made none: the usual base.
  const base = agent.base || workspace.base || '';
  const usual = workspace.usual?.base ?? '';
  const current = workspace.branch || agent.branch;
  // The usual base first, then the rest where the repository lists them, so a branch keeps its place whichever is
  // compared with; the one compared with now is listed even when the repository's list lacks it. Branches only on
  // origin are compared by their name: the engine takes origin's copy of a branch when there is one. The usual base
  // is listed even when it is the branch the folder is on, so a choice can always be let go.
  const bases = [
    ...new Set(
      [usual, ...workspace.branches.map((branch) => branch.name.replace(/^origin\//, '')), base].filter(
        (name) => name && (name === usual || name !== current),
      ),
    ),
  ];
  // Branches are found by what their names hold, wherever in the name: they are alike enough (`feat/…`) that letters
  // merely in order would find most of them.
  const typed = text.trim().toLowerCase();
  const found = bases.filter((name) => name.toLowerCase().includes(typed));
  // The run shown, as places in the list: newest first, so the first place is the newer one.
  const from = shown.kind === 'commits' ? commits.findIndex((commit) => commit.sha === shown.newest) : -1;
  const to = shown.kind === 'commits' ? commits.findIndex((commit) => commit.sha === shown.oldest) : -1;
  const within = (place: number) => from >= 0 && to >= 0 && place >= from && place <= to;
  const against = base ? `vs ${base}` : '';
  const words = wordsOf(shown, against, commits);
  const began = workspace.turn ? Date.parse(workspace.turn.at) : Number.NaN;

  // A menu opened again starts at its own rows, and the platform says when it has closed it itself.
  useEffect(() => {
    if (open) return;
    setPage('top');
    backFrom.current = 'top';
  }, [open]);
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);
  // Placed again when a page takes the rows' place, which changes its height. The keys go to the search where there is
  // one; else to the row that opened the page just left, to the one shown, or to the first.
  useLayoutEffect(() => {
    const node = panel.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, open);
    if (!open || !anchor) return;
    placeBy(node, anchor);
    if (page === 'branches') field.current?.focus();
    else
      (
        node.querySelector<HTMLElement>(`[data-opens=${backFrom.current}]`) ??
        node.querySelector<HTMLElement>('[aria-selected=true]') ??
        node.querySelector<HTMLElement>('[role=option]')
      )?.focus();
  }, [open, page]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: brings the branch the keys are on into view each time they move
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.rows .at')?.scrollIntoView?.({ block: 'nearest' });
  }, [at, page]);

  const done = (next: ChangesShown) => {
    setOpen(false);
    source.showChanges(agent.id, next);
    button.current?.focus();
  };
  const compareWith = (name: string) => {
    setOpen(false);
    button.current?.focus();
    // The commits listed are those since the branch left the base: another base lists others, so all of it shows.
    if (name !== base && shown.kind !== 'all') source.showChanges(agent.id, { kind: 'all' });
    // The usual base is followed, never chosen: picking it lets go of a choice, one that names the same branch too.
    if (name === usual) source.setAgent(agent.id, { base: '' });
    else if (name !== base) source.setAgent(agent.id, { base: name });
  };
  const pickCommit = (event: MouseEvent, place: number) => {
    const sha = commits[place]?.sha;
    if (!sha) return;
    if (!event.shiftKey) return done({ kind: 'commits', newest: sha, oldest: sha });
    // With Shift the page stays open, so a run is made and changed in place: the first commit pressed starts it, the
    // next ones grow it to take them in, and one pressed inside it ends it there.
    const [newer, older] =
      from < 0 || to < 0 ? [place, place] : place < from ? [place, to] : place > to ? [from, place] : [from, place];
    source.showChanges(agent.id, {
      kind: 'commits',
      newest: commits[newer]?.sha ?? sha,
      oldest: commits[older]?.sha ?? sha,
    });
  };
  // A page opens afresh: nothing typed, and the keys on the branch compared with now, so Return there changes nothing.
  const go = (next: Page) => {
    setText('');
    setAt(Math.max(bases.indexOf(base), 0));
    setPage(next);
  };
  const back = () => {
    backFrom.current = page;
    setPage('top');
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const typing = event.target === field.current;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      // The search keeps the keyboard and the keys move through the branches under it; other rows take it themselves.
      if (page === 'branches') {
        if (found.length) setAt((at + step + found.length) % found.length);
        return;
      }
      const rows = [...(panel.current?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];
      rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length]?.focus();
    } else if (event.key === 'Enter' && typing) {
      event.preventDefault();
      const name = found[at];
      if (name) compareWith(name);
    } else if (
      page !== 'top' &&
      // Escape leaves a page for the menu's own rows; the menu goes on the next one. Left leaves it too, except in the
      // search while there is text for it to move the caret through, or while it is held down, having just run out.
      (event.key === 'Escape' ||
        (event.key === 'ArrowLeft' && !(typing && (event.repeat || (field.current?.selectionEnd ?? 0) > 0))))
    ) {
      event.preventDefault();
      back();
    }
  };

  // A row is its words, a quiet hint at its right end and a check when it is what is shown. One that can't be picked
  // now (`off`) stays in the list, reached by the arrows like the rest, and its hint says why. One that opens a page
  // (`opens`) ends in a chevron, and Right opens it as a press does. `rule` draws a line above it.
  const row = (
    name: string,
    hint: string,
    chosen: boolean,
    pick: () => void,
    { off, opens, rule }: { off?: boolean; opens?: Page; rule?: boolean } = {},
  ) => (
    <button
      type="button"
      className={cx('mi', rule && 'rule')}
      role="option"
      aria-selected={chosen}
      aria-disabled={off || undefined}
      data-opens={opens}
      tabIndex={chosen ? 0 : -1}
      onClick={off ? undefined : pick}
      onKeyDown={opens ? (event) => event.key === 'ArrowRight' && pick() : undefined}
    >
      <span className="grow">{name}</span>
      {hint ? <small className="clip">{hint}</small> : null}
      {chosen ? <Icon name="check" size="sm" /> : null}
      {opens ? <Icon name="right" size="sm" /> : null}
    </button>
  );
  const head = (title: string) => (
    <button type="button" className="mi" aria-label={`Back from ${title}`} onClick={back}>
      <Icon name="left" size="sm" />
      <b className="grow">{title}</b>
    </button>
  );

  return (
    <>
      <button
        type="button"
        className={cx('tb keep pick compare', open && 'open')}
        ref={button}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Changes shows: ${words.long}${words.quiet ? ` ${words.quiet}` : ''}`}
        onClick={() => setOpen(!open)}
      >
        <Icon name={words.icon} size="sm" />
        <span className="clip long">
          {words.long}
          {words.quiet ? <em> {words.quiet}</em> : null}
        </span>
        <span className="short">{words.short}</span>
        <Icon name="down" size="sm" />
      </button>
      <div
        className="menu picks compare-menu"
        id={id}
        ref={panel}
        role="dialog"
        aria-label="What Changes shows"
        popover="auto"
        hidden={!open}
        onKeyDown={key}
      >
        {!open ? null : page === 'branches' ? (
          <>
            {head('Compare against')}
            <div className="field sm">
              <Icon name="search" size="sm" />
              <input
                ref={field}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${id}-branches`}
                aria-activedescendant={found.length ? `${id}-${at}` : undefined}
                aria-label="Search branches"
                autoComplete="off"
                spellCheck={false}
                value={text}
                placeholder="Search branches"
                onChange={(event) => {
                  setText(event.target.value);
                  setAt(0);
                }}
              />
            </div>
            <div className="rows" id={`${id}-branches`} role="listbox" aria-label="Branches to compare against">
              {found.map((name, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the search keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                // biome-ignore lint/a11y/useFocusableInteractive: the search keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                <div
                  className={cx('mi', index === at && 'at')}
                  role="option"
                  id={`${id}-${index}`}
                  aria-selected={name === base}
                  key={name}
                  onClick={() => compareWith(name)}
                  // The pointer moved, not the list scrolled under it by the keys: only then are the keys on its row.
                  onPointerMove={() => index !== at && setAt(index)}
                >
                  <span className="grow clip mono">{name}</span>
                  {name === usual ? <small>{usualBecause[workspace.usual?.from ?? 'default']}</small> : null}
                  {name === base ? <Icon name="check" size="sm" /> : null}
                </div>
              ))}
            </div>
            {found.length ? null : <p className="picks-none">No branch matches</p>}
          </>
        ) : page === 'commits' ? (
          <>
            {head('Commits')}
            <div className="rows" role="listbox" aria-label="Commits" aria-multiselectable="true">
              {commits.map((commit, place) => (
                <button
                  type="button"
                  className="mi"
                  role="option"
                  aria-selected={within(place)}
                  tabIndex={place === from ? 0 : -1}
                  key={commit.sha}
                  // Shift would select the list's words between the last press and this one.
                  onMouseDown={(event) => event.shiftKey && event.preventDefault()}
                  onClick={(event) => pickCommit(event, place)}
                >
                  <span className="grow clip">{commit.subject || commit.short}</span>
                  <small className="mono">{commit.short}</small>
                  {within(place) ? <Icon name="check" size="sm" /> : null}
                </button>
              ))}
            </div>
            {commits.length > 1 ? <p className="picks-none">Shift-click for a range</p> : null}
          </>
        ) : (
          <div className="rows" role="listbox" aria-label="What Changes shows">
            {row('All changes', against, shown.kind === 'all', () => done({ kind: 'all' }))}
            {row(
              'Last turn',
              !workspace.turn ? 'after its next turn' : Number.isNaN(began) ? '' : `since ${timeOfDay(began)}`,
              shown.kind === 'turn',
              () => done({ kind: 'turn' }),
              { off: !workspace.turn },
            )}
            {row('Uncommitted changes', '', shown.kind === 'uncommitted', () => done({ kind: 'uncommitted' }))}
            {commits.length
              ? row(
                  'Commits',
                  shown.kind === 'commits' ? words.short : String(commits.length),
                  shown.kind === 'commits',
                  () => go('commits'),
                  { opens: 'commits', rule: true },
                )
              : null}
            {bases.length
              ? row('Compare against', base, false, () => go('branches'), { opens: 'branches', rule: !commits.length })
              : null}
          </div>
        )}
      </div>
    </>
  );
}
