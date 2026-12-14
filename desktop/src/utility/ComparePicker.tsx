import { type KeyboardEvent, type MouseEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { timeOfDay } from '../lib/time.ts';
import type { Agent, ChangesShown, CommitInfo, Workspace } from '../model/types.ts';
import { useSource } from '../world.tsx';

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
  const run =
    newest >= 0 && oldest >= 0
      ? `${oldest - newest + 1} commits`
      : `${commits[oldest]?.short ?? shown.oldest.slice(0, 7)}–${one?.short ?? shown.newest.slice(0, 7)}`;
  return { icon: 'commit', long: run, quiet: '', short: run };
}

const usualBecause = {
  'pull-request': 'pull request’s base',
  worktree: 'worktree’s start',
  default: 'default',
};

type Page = 'top' | 'commits' | 'branches';

export function ComparePicker({ agent, workspace }: { agent: Agent; workspace: Workspace }) {
  const source = useSource();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page>('top');
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const backFrom = useRef<Page>('top');
  const id = useId();
  const shown = workspace.shown ?? { kind: 'all' };
  const commits = workspace.commits ?? [];
  const base = agent.base || workspace.base || '';
  const usual = workspace.usual?.base ?? '';
  const current = workspace.branch || agent.branch;
  const bases = [
    ...new Set(
      [usual, ...workspace.branches.map((branch) => branch.name.replace(/^origin\//, '')), base].filter(
        (name) => name && (name === usual || name !== current),
      ),
    ),
  ];
  const typed = text.trim().toLowerCase();
  const found = bases.filter((name) => name.toLowerCase().includes(typed));
  const from = shown.kind === 'commits' ? commits.findIndex((commit) => commit.sha === shown.newest) : -1;
  const to = shown.kind === 'commits' ? commits.findIndex((commit) => commit.sha === shown.oldest) : -1;
  const within = (place: number) => from >= 0 && to >= 0 && place >= from && place <= to;
  const against = base ? `vs ${base}` : '';
  const words = wordsOf(shown, against, commits);
  const began = workspace.turn ? Date.parse(workspace.turn.at) : Number.NaN;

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
    if (name !== base && shown.kind !== 'all') source.showChanges(agent.id, { kind: 'all' });
    if (name === usual) source.setAgent(agent.id, { base: '' });
    else if (name !== base) source.setAgent(agent.id, { base: name });
  };
  const pickCommit = (event: MouseEvent, place: number) => {
    const sha = commits[place]?.sha;
    if (!sha) return;
    if (!event.shiftKey) return done({ kind: 'commits', newest: sha, oldest: sha });
    const [newer, older] =
      from < 0 || to < 0 ? [place, place] : place < from ? [place, to] : place > to ? [from, place] : [from, place];
    source.showChanges(agent.id, {
      kind: 'commits',
      newest: commits[newer]?.sha ?? sha,
      oldest: commits[older]?.sha ?? sha,
    });
  };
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
      (event.key === 'Escape' ||
        (event.key === 'ArrowLeft' && !(typing && (event.repeat || (field.current?.selectionEnd ?? 0) > 0))))
    ) {
      event.preventDefault();
      back();
    }
  };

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
