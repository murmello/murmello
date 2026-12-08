import { type KeyboardEvent, type MouseEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBeside, placeBy, showAsPopover } from '../lib/place.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { useStore } from '../model/store.ts';
import { openImportCookies } from '../model/ui.ts';
import { setWeb, type WebSettings, webSettings } from '../model/web-settings.ts';
import { useAskTwice } from './ask-twice.ts';
import { menuKeys, menuRows } from './menu-keys.ts';

/** The settings under More settings: each a tick, kept for every agent's Web tab. */
const settingRows: { key: keyof WebSettings; name: string }[] = [
  { key: 'linksInside', name: 'Open links in a Web tab' },
  { key: 'openWritten', name: 'Auto-open files agents write' },
];

/** A tool of the tab's top row, which is a row of the menu instead while the tab is too narrow for it up there. */
export interface WebTool {
  icon: string;
  name: string;
  note: string | null;
  run: () => void;
}

/**
 * The Web tab's menu, behind its three dots: the page's link and a picture of all of it; the Web tabs' store, which
 * every agent's Web tab shares (cookies brought over from another browser, or everything emptied); and More settings,
 * a row that opens its ticks beside the menu, on rest or a press, as the model menu's rows do. With the keys: the
 * arrows move among the rows, Right on More settings opens its ticks and Left comes back from them. `tools` come
 * first, and only in a narrow tab (the styles say when): what its top row has no room for then.
 */
export function WebMenu({ page, address, tools }: { page: () => number | null; address: string; tools: WebTool[] }) {
  const web = shell()?.web;
  const settings = useStore(webSettings, (all) => all);
  const [open, setOpen] = useState(false);
  /** The settings open beside the menu: the row they opened from. */
  const [side, setSide] = useState<DOMRect | null>(null);
  const resting = useRef<number | undefined>(undefined);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const settingsRow = useRef<HTMLButtonElement>(null);
  /** Whether the settings were opened with a key: their first row then takes the keys. */
  const byKey = useRef(false);
  const id = useId();

  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') {
        setOpen(false);
        setSide(null);
      }
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);
  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, open);
    if (!open || !anchor) return;
    placeBy(node, anchor);
    menuRows(node)[0]?.focus();
  }, [open]);
  // The list beside is inside the menu, so it is part of it: a press in it doesn't close the menu.
  useLayoutEffect(() => {
    const node = beside.current;
    const menu = list.current;
    if (!node || !menu || !side) return;
    const box = menu.getBoundingClientRect();
    const up = button.current ? box.bottom <= button.current.getBoundingClientRect().top : false;
    placeBeside(node, side, box, 8, up);
    if (!byKey.current) return;
    byKey.current = false;
    menuRows(node)[0]?.focus();
  }, [side]);

  const act = (done: () => void) => () => {
    setOpen(false);
    setSide(null);
    done();
    button.current?.focus();
  };
  const copy = () =>
    void navigator.clipboard.writeText(address).then(
      () => toast('Copied the link'),
      () => toast('The link couldn’t be copied.'),
    );
  const save = () => {
    const shown = page();
    if (shown === null || !web) return;
    web.saveScreenshot(shown).then(
      (saved) => {
        if ('done' in saved) toast('Saved the screenshot');
        else if (saved.failed !== 'cancelled') toast('The screenshot couldn’t be saved.');
      },
      () => toast('The screenshot couldn’t be saved.'),
    );
  };
  const clear = () =>
    void web?.clearData().then(
      () => toast('Cleared the Web tabs’ cookies, cache and storage'),
      () => toast('The browsing data couldn’t be cleared.'),
    );
  // Clearing signs every Web tab out of every site: its row asks once more, the menu staying open for the answer.
  const clears = useAskTwice(act(clear), open);
  // A press opens the settings at once; resting on the row opens them after a moment, so a pointer crossing the row on
  // its way elsewhere doesn't.
  const opensNow = (event: MouseEvent<HTMLElement>) => {
    window.clearTimeout(resting.current);
    // A press made with a key (Enter, Space) has no pointer behind it.
    byKey.current = event.detail === 0;
    setSide(event.currentTarget.getBoundingClientRect());
  };
  const opens = (event: { currentTarget: HTMLElement }) => {
    const row = event.currentTarget.getBoundingClientRect();
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setSide(row), 220);
  };
  const leaves = () => window.clearTimeout(resting.current);
  const closesSide = () => {
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setSide(null), 220);
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = event.target as HTMLElement;
    if (event.key === 'ArrowRight' && from === settingsRow.current) {
      event.preventDefault();
      window.clearTimeout(resting.current);
      byKey.current = true;
      setSide(from.getBoundingClientRect());
    } else if (event.key === 'ArrowLeft' && beside.current?.contains(from)) {
      event.preventDefault();
      window.clearTimeout(resting.current);
      setSide(null);
      settingsRow.current?.focus();
    } else menuKeys(event);
  };

  /** A row. `id` is for one whose name changes while it stays the same row, so the keyboard stays on it. */
  const row = (
    icon: string,
    name: string,
    note: string | null,
    onClick: () => void,
    look: { danger?: boolean; narrow?: boolean; id?: string } = {},
  ) => (
    <button
      type="button"
      className={cx('mi', look.narrow && 'narrow')}
      key={look.id ?? name}
      role="menuitem"
      tabIndex={-1}
      onMouseEnter={side ? closesSide : undefined}
      onClick={onClick}
    >
      <Icon name={icon} />
      <span className="grow">
        <b className={cx(look.danger && 'danger')}>{name}</b>
        {note ? <small>{note}</small> : null}
      </span>
    </button>
  );

  return (
    <>
      <button
        type="button"
        className={cx('ib pick', open && 'open')}
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label="More"
        data-tip="More"
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      <div
        className="menu picks web-menu"
        id={id}
        ref={list}
        role="menu"
        aria-label="More"
        popover="auto"
        hidden={!open}
        onKeyDown={keys}
      >
        {open ? (
          <>
            {tools.map((each) => row(each.icon, each.name, each.note, act(each.run), { narrow: true }))}
            {tools.length ? <hr className="narrow" /> : null}
            {address ? row('copy', 'Copy link', null, act(copy)) : null}
            {address && web ? row('camera', 'Save screenshot', 'All of the page', act(save)) : null}
            {address ? <hr /> : null}
            {row('download', 'Import cookies…', 'From another browser on this Mac', act(openImportCookies))}
            {web
              ? row(
                  'x',
                  clears.sure ? 'Clear browsing data?' : 'Clear browsing data',
                  clears.sure
                    ? 'Press again to clear it. Every Web tab is signed out.'
                    : 'Cookies, cache and storage of every Web tab',
                  clears.press,
                  { danger: true, id: 'clear' },
                )
              : null}
            <hr />
            <button
              type="button"
              className={cx('mi', side && 'on')}
              ref={settingsRow}
              role="menuitem"
              tabIndex={-1}
              aria-haspopup="menu"
              aria-expanded={!!side}
              onMouseEnter={opens}
              onMouseLeave={leaves}
              onClick={opensNow}
            >
              <Icon name="gear" />
              <span className="grow">
                <b>More settings</b>
              </span>
              <Icon name="right" size="sm" />
            </button>
            {side ? (
              <div
                className="menu web-beside"
                ref={beside}
                role="menu"
                aria-label="More settings"
                onMouseEnter={() => window.clearTimeout(resting.current)}
              >
                {settingRows.map((each) => (
                  <button
                    type="button"
                    className="mi"
                    role="menuitemcheckbox"
                    aria-checked={settings[each.key]}
                    tabIndex={-1}
                    key={each.key}
                    onClick={() => setWeb({ [each.key]: !settings[each.key] })}
                  >
                    <span className="grow">
                      <b>{each.name}</b>
                    </span>
                    <Icon name="check" size="sm" className={cx(!settings[each.key] && 'off')} />
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
