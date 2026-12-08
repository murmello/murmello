import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { changesView, setChangesView } from '../model/changes-view.ts';
import { useStore } from '../model/store.ts';
import type { Agent, ChangedFile } from '../model/types.ts';
import { setOpenFiles } from '../model/ui.ts';
import { MENU_ROWS, menuKeys } from './menu-keys.ts';

/** One row of the menu. A row with `on` is a setting, on or off: pressing it changes it and leaves the menu open, so
 *  several can be set in one go. Any other row closes the menu. `off` is a row that would change nothing now; `rule`
 *  draws a line above the row. */
interface Row {
  name: string;
  hint?: string;
  on?: boolean;
  off?: boolean;
  rule?: boolean;
  run: () => void;
}

/** The rest of what Changes can do, behind one button at the end of its top row: find, fold every file or open them
 *  all, and how a diff is drawn (`model/changes-view.ts`). */
export function ChangesMenu({
  agent,
  files,
  open,
  find,
}: {
  agent: Agent;
  files: ChangedFile[];
  /** The paths of the files that are open. */
  open: string[];
  /** Opens find. */
  find: () => void;
}) {
  const view = useStore(changesView, (state) => state);
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  // A file too large to show has nothing to open.
  const folds = files.filter((file) => !file.cut).map((file) => file.path);
  const unfolded = folds.filter((path) => open.includes(path)).length;

  const rows: Row[] = [
    { name: 'Find in changes', hint: shortcut('F'), off: !files.length, run: find },
    { name: 'Collapse all files', off: !unfolded, rule: true, run: () => setOpenFiles(agent.id, []) },
    { name: 'Expand all files', off: unfolded === folds.length, run: () => setOpenFiles(agent.id, folds) },
    { name: 'Side by side', on: view.beside, rule: true, run: () => setChangesView({ beside: !view.beside }) },
    { name: 'Word wrap', on: view.wrap, run: () => setChangesView({ wrap: !view.wrap }) },
    {
      name: 'Hide whitespace changes',
      on: view.hideWhitespace,
      run: () => setChangesView({ hideWhitespace: !view.hideWhitespace }),
    },
  ];

  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setShown(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);

  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, shown);
    if (!shown || !anchor) return;
    placeBy(node, anchor);
    node.querySelector<HTMLElement>(MENU_ROWS)?.focus();
  }, [shown]);

  return (
    <>
      <button
        type="button"
        className={cx('ib pick', shown && 'open')}
        ref={button}
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-controls={id}
        aria-label="More"
        data-tip="More"
        onClick={() => setShown(!shown)}
      >
        <Icon name="more" />
      </button>
      <div
        className="menu picks changes-menu"
        id={id}
        ref={list}
        role="menu"
        aria-label="More"
        popover="auto"
        hidden={!shown}
        onKeyDown={menuKeys}
      >
        {shown
          ? rows.map((row) => (
              <button
                type="button"
                className={cx('mi', row.rule && 'rule')}
                {...(row.on === undefined
                  ? { role: 'menuitem' }
                  : { role: 'menuitemcheckbox', 'aria-checked': row.on })}
                tabIndex={-1}
                disabled={row.off}
                key={row.name}
                onClick={() => {
                  if (row.on === undefined) {
                    // The keyboard goes back to the button before the row acts, so find takes it from there.
                    setShown(false);
                    button.current?.focus();
                  }
                  row.run();
                }}
              >
                <span className="grow">{row.name}</span>
                {row.hint ? <small>{row.hint}</small> : null}
                {row.on ? <Icon name="check" size="sm" /> : null}
              </button>
            ))
          : null}
      </div>
    </>
  );
}
