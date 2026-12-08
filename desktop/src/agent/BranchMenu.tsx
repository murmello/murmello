import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, cx, Icon } from '../kit.tsx';
import { placeBeside, placeBy, showAsPopover } from '../lib/place.ts';
import { toast } from '../lib/toast.tsx';
import type { BranchOutcome } from '../model/source.ts';
import type { Agent, Branch } from '../model/types.ts';
import { showTab } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';

const ROOM = 6;

/** Why a branch cannot be called this, or null when it can: what git itself would refuse is said before it is asked. */
export function branchNameProblem(name: string, taken: string[]): string | null {
  const text = name.trim();
  if (!text) return 'A branch needs a name.';
  if (/[\s~^:?*[\\]/.test(text) || text.includes('..') || text.includes('@{'))
    return 'A name cannot hold a space or any of ~ ^ : ? * [ \\';
  if (/^[-/.]|[/.]$|\.lock$|\/\//.test(text)) return 'A name cannot begin or end that way.';
  if (taken.includes(text)) return `There is already a branch called ${text}.`;
  return null;
}

/** Something the menu can do. `stays` leaves the menu open after it; `rule` draws a line above it. */
interface Act {
  id: string;
  name: string;
  icon: string;
  note?: string | undefined;
  off?: boolean;
  stays?: boolean;
  rule?: boolean;
  danger?: boolean;
  run: () => void;
}

type Form = { kind: 'new'; from: string } | { kind: 'rename'; branch: string };

/** Says how an operation went once it is known: `done` when it was made, `nothing` when it was so already. A refusal
 *  is said by the source, so nothing here claims what did not happen. */
const after = (went: Promise<BranchOutcome>, done: string, nothing = done) =>
  void went.then((how) => {
    if (how !== 'refused') toast(how === 'nothing' ? nothing : done);
  });

/** The branch an agent's folder is on, and everything to do with branches that matters here: go to another one,
 *  start one, bring one in or follow one, compare with one, rename or delete one. Type to find a branch or an action;
 *  a branch opens what can be done with it beside the list. */
export function BranchMenu({ agent }: { agent: Agent }) {
  const source = useSource();
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  /** The branch whose actions are open beside the list, the action the keys are on, and which of the two has them. */
  const [beside, setBeside] = useState<string | null>(null);
  const [besideAt, setBesideAt] = useState(0);
  const [inActs, setInActs] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [name, setName] = useState('');
  /** The branch Delete was pressed on once: it goes on the second press. */
  const [sure, setSure] = useState<string | null>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const acts = useRef<HTMLDivElement>(null);
  const hover = useRef(0);
  const listId = useId();

  const branches = workspace?.branches ?? [];
  const on = agent.branch;
  const mine = branches.find((branch) => !branch.remote && branch.name === on);
  const unpushed = workspace?.unpushed ?? 0;
  const own = branches.filter((branch) => !branch.remote).map((branch) => branch.name);

  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };
  const begin = (next: Form) => {
    setForm(next);
    setName(next.kind === 'rename' ? next.branch : '');
    setBeside(null);
  };

  const startFrom = (from: string): Act => ({
    id: 'new',
    name: `New branch from ${from}…`,
    icon: 'plus',
    stays: true,
    run: () => begin({ kind: 'new', from }),
  });
  const rename = (branch: string): Act => ({
    id: 'rename',
    name: 'Rename…',
    icon: 'edit',
    stays: true,
    rule: true,
    run: () => begin({ kind: 'rename', branch }),
  });

  /** What can be done with a branch: less with the one the folder is on, and nothing that changes a remote one. */
  const actsFor = (branch: Branch): Act[] => {
    if (branch === mine) return [startFrom(on), rename(on)];
    const short = branch.remote ? branch.name.slice(branch.name.indexOf('/') + 1) : branch.name;
    const list: Act[] = [
      {
        id: 'switch',
        name: `Switch to ${short}`,
        icon: 'branch',
        off: short === on,
        run: () => after(source.switchBranch(agent.id, branch.name), `On ${short} now.`),
      },
      startFrom(branch.name),
      {
        id: 'compare',
        name: `Compare ${on} with ${branch.name}`,
        icon: 'changes',
        rule: true,
        run: () => {
          // A commit or what isn't committed, shown alone, is of the base it had: against another, all of it shows.
          source.showChanges(agent.id, { kind: 'all' });
          source.setAgent(agent.id, { base: short });
          showTab(agent.id, 'changes');
          toast(`Changes shows ${on} against ${short}.`);
        },
      },
      {
        id: 'merge',
        name: `Merge ${branch.name} into ${on}`,
        icon: 'merge',
        rule: true,
        run: () =>
          after(
            source.mergeBranch(agent.id, branch.name),
            `Merged ${branch.name} into ${on}.`,
            `${on} already has everything in ${branch.name}.`,
          ),
      },
      {
        id: 'rebase',
        name: `Rebase ${on} onto ${branch.name}`,
        icon: 'move',
        run: () =>
          after(
            source.rebaseOnto(agent.id, branch.name),
            `Rebased ${on} onto ${branch.name}.`,
            `${on} is already on top of ${branch.name}.`,
          ),
      },
    ];
    if (branch.remote) return list;
    const asked = sure === branch.name;
    return [
      ...list,
      rename(branch.name),
      {
        id: 'delete',
        name: asked ? `Delete ${branch.name}? Press again` : 'Delete',
        icon: 'x',
        danger: true,
        stays: !asked,
        run: () => {
          if (!asked) return setSure(branch.name);
          after(source.deleteBranch(agent.id, branch.name), `Deleted ${branch.name}.`);
        },
      },
    ];
  };

  // What is typed finds branches and actions alike: those whose names hold it, wherever in the name. Branch names
  // are alike enough (`feat/…`, `origin/…`) that letters merely in order would find most of them.
  const typed = text.trim();
  const fits = (found: string) => found.toLowerCase().includes(typed.toLowerCase());
  const tops = [startFrom(on)].filter((act) => fits(act.name));
  const local = branches.filter((branch) => !branch.remote && fits(branch.name));
  const remote = branches.filter((branch) => branch.remote && fits(branch.name));
  const rows: ({ act: Act } | { branch: Branch })[] = [
    ...tops.map((act) => ({ act })),
    ...local.map((branch) => ({ branch })),
    ...remote.map((branch) => ({ branch })),
  ];
  const besideOf = beside ? branches.find((branch) => branch.name === beside) : undefined;
  const besideActs = besideOf ? actsFor(besideOf) : [];
  const shownBeside = open && !form && besideActs.length > 0;

  const run = (act: Act) => {
    if (act.off) return;
    act.run();
    if (!act.stays) close();
  };
  const openBeside = (branch: string, keys: boolean) => {
    setBeside(branch);
    setBesideAt(0);
    setInActs(keys);
    setSure(null);
  };

  // A menu opened again starts afresh, and the platform says when it has closed it itself.
  useEffect(() => {
    if (open) return;
    setText('');
    setAt(0);
    setBeside(null);
    setForm(null);
    setSure(null);
    setInActs(false);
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again when its rows change, which changes its height
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    showAsPopover(node, open);
    if (!open || !chip.current) return;
    placeBy(node, chip.current);
    if (!form) field.current?.focus();
  }, [open, form, rows.length]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again when the row it stands beside, or what it lists, changes
  useLayoutEffect(() => {
    const node = acts.current;
    const first = panel.current;
    if (!node || !first) return;
    showAsPopover(node, shownBeside);
    const row = first.querySelector<HTMLElement>('[data-beside=true]');
    if (shownBeside && row) placeBeside(node, row.getBoundingClientRect(), first.getBoundingClientRect(), ROOM);
  }, [shownBeside, beside, besideActs.length, at]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls the row picked into view each time the pick moves
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.rows .at')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);
  useEffect(() => () => window.clearTimeout(hover.current), []);

  const problem = form
    ? branchNameProblem(name, form.kind === 'rename' ? own.filter((each) => each !== form.branch) : own)
    : null;
  const unchanged = form?.kind === 'rename' && name.trim() === form.branch;
  const submit = () => {
    if (!form || problem || unchanged) return;
    const made = name.trim();
    if (form.kind === 'new') {
      after(source.createBranch(agent.id, made, form.from), `Started ${made} from ${form.from}, and on it now.`);
    } else {
      after(source.renameBranch(agent.id, form.branch, made), `${form.branch} is called ${made} now.`);
    }
    close();
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (form) {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      } else if (event.key === 'Escape') {
        // Escape leaves the form for the list; the menu goes on the next one.
        event.preventDefault();
        setForm(null);
      }
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const row = rows[at];
    if (inActs && shownBeside) {
      if (step) {
        event.preventDefault();
        setBesideAt((besideAt + step + besideActs.length) % besideActs.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const act = besideActs[besideAt];
        if (act) run(act);
      } else if (event.key === 'ArrowLeft' || event.key === 'Escape') {
        event.preventDefault();
        setInActs(false);
        setBeside(null);
      }
      return;
    }
    if (step) {
      event.preventDefault();
      if (rows.length) setAt((at + step + rows.length) % rows.length);
      setBeside(null);
    } else if (
      event.key === 'Enter' ||
      (event.key === 'ArrowRight' && row && 'branch' in row && field.current?.selectionStart === text.length)
    ) {
      if (!row) return;
      event.preventDefault();
      if ('act' in row) run(row.act);
      else openBeside(row.branch.name, true);
    } else if (event.key === 'Escape' && beside) {
      event.preventDefault();
      setBeside(null);
    }
  };

  // The pointer resting on a branch opens what can be done with it; passing over one on the way to the list beside
  // it does not, so the wait is longer while that list is open.
  const rest = (index: number, branch: string | null) => {
    window.clearTimeout(hover.current);
    hover.current = window.setTimeout(
      () => {
        setAt(index);
        if (branch) openBeside(branch, false);
        else setBeside(null);
      },
      beside ? 160 : 70,
    );
  };

  if (!branches.length)
    return (
      <span className="chip on-branch">
        <Icon name="branch" size="sm" />
        <span className="mono">{on}</span>
      </span>
    );

  const head = (title: string) => <h3>{title}</h3>;
  const branchRow = (branch: Branch) => {
    const index = rows.findIndex((row) => 'branch' in row && row.branch === branch);
    const here = branch === mine;
    const ahead = here ? unpushed : branch.ahead;
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
      // biome-ignore lint/a11y/useFocusableInteractive: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
      <div
        className={cx('mi', index === at && 'at')}
        role="option"
        id={`${listId}-${index}`}
        aria-selected={index === at}
        aria-current={here ? 'true' : undefined}
        data-beside={branch.name === beside}
        key={branch.name}
        onClick={() => {
          window.clearTimeout(hover.current);
          setAt(index);
          if (beside === branch.name) setBeside(null);
          else openBeside(branch.name, false);
        }}
        onPointerEnter={() => rest(index, branch.name)}
      >
        <Icon name={here ? 'check' : 'branch'} size="sm" />
        <span className="grow clip mono">{branch.name}</span>
        {branch.upstream || ahead || branch.behind ? (
          <small>
            {here || !branch.upstream ? null : branch.upstream}
            {ahead ? ` ↑${ahead}` : ''}
            {branch.behind ? ` ↓${branch.behind}` : ''}
          </small>
        ) : null}
        <Icon name="right" size="sm" />
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        className={cx('chip pick on-branch', open && 'open')}
        ref={chip}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Branch: ${on}`}
        data-tip="Branches"
        onClick={() => setOpen(!open)}
      >
        <Icon name="branch" size="sm" />
        <span className="mono clip">{on}</span>
        <Icon name="down" size="sm" />
      </button>
      <div
        className="menu picks branches"
        ref={panel}
        role="dialog"
        aria-label="Branches"
        popover="auto"
        hidden={!open}
        onKeyDown={key}
      >
        {open && form ? (
          <div className="rename">
            <label htmlFor={`${listId}-name`}>
              {form.kind === 'new' ? `New branch from ${form.from}` : `Rename ${form.branch}`}
            </label>
            <div className="field sm">
              <Icon name="branch" size="sm" />
              <input
                id={`${listId}-name`}
                type="text"
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={name}
                placeholder="feat/its-name"
                aria-invalid={Boolean(name && problem)}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <small role="status">
              {name && problem
                ? problem
                : form.kind === 'new'
                  ? `${agent.name}'s folder goes onto it at once.`
                  : 'Only the name changes.'}
            </small>
            <div className="foot">
              <Button kind="quiet" small onClick={() => setForm(null)}>
                Back
              </Button>
              <Button kind="pri" small disabled={Boolean(problem) || unchanged} onClick={submit}>
                {form.kind === 'new' ? 'Start branch' : 'Rename'}
              </Button>
            </div>
          </div>
        ) : open ? (
          <>
            <div className="field sm">
              <Icon name="search" size="sm" />
              <input
                ref={field}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={rows.length ? `${listId}-${at}` : undefined}
                aria-label="Search branches and actions"
                autoComplete="off"
                spellCheck={false}
                value={text}
                placeholder="Search branches and actions"
                onChange={(event) => {
                  setText(event.target.value);
                  setAt(0);
                  setBeside(null);
                }}
              />
            </div>
            <div className="rows" id={listId} role="listbox" aria-label="Branches and actions">
              {tops.map((act, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                // biome-ignore lint/a11y/useFocusableInteractive: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                <div
                  className={cx('mi', index === at && 'at', act.off && 'off')}
                  role="option"
                  id={`${listId}-${index}`}
                  aria-selected={index === at}
                  aria-disabled={act.off}
                  key={act.id}
                  onClick={() => run(act)}
                  onPointerEnter={() => rest(index, null)}
                >
                  <Icon name={act.icon} size="sm" />
                  <span className="grow clip">{act.name}</span>
                  {act.note ? <small>{act.note}</small> : null}
                </div>
              ))}
              {local.length ? head('Local') : null}
              {local.map(branchRow)}
              {remote.length ? head('Remote') : null}
              {remote.map(branchRow)}
              {rows.length ? null : <p className="none">Nothing matches "{typed}".</p>}
            </div>
            <div
              className="menu picks branch-acts"
              ref={acts}
              role="menu"
              aria-label={`What to do with ${beside ?? 'a branch'}`}
              popover="manual"
              hidden={!shownBeside}
              onPointerEnter={() => window.clearTimeout(hover.current)}
            >
              {besideActs.map((act, index) => (
                <button
                  type="button"
                  className={cx('mi', inActs && index === besideAt && 'at', act.rule && 'rule', act.danger && 'danger')}
                  role="menuitem"
                  tabIndex={-1}
                  disabled={act.off}
                  key={act.id}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerEnter={() => {
                    setInActs(true);
                    setBesideAt(index);
                  }}
                  onClick={() => run(act)}
                >
                  <Icon name={act.icon} size="sm" />
                  <span className="grow clip">{act.name}</span>
                  {act.note ? <small>{act.note}</small> : null}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
