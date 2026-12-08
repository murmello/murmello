import type { KeyboardEvent } from 'react';

/** The rows of a menu the keys move among: its items that can be pressed. */
export const MENU_ROWS = '[role^=menuitem]:not(:disabled)';

/** The rows of one menu that are drawn, without those of a menu opened inside it. A row the styles leave out (one
 *  that is there only at some widths) takes no key. */
export const menuRows = (menu: HTMLElement): HTMLElement[] =>
  [...menu.querySelectorAll<HTMLElement>(MENU_ROWS)].filter(
    (row) => row.closest('[role=menu]') === menu && row.getClientRects().length > 0,
  );

/** A menu's keys, for its `onKeyDown`: Down and Up move among its rows and go round at the ends, Home and End go to
 *  the ends. The menu is the one nearest the row the key was pressed in, so one handler on a menu also serves a menu
 *  opened inside it. */
export function menuKeys(event: KeyboardEvent<HTMLElement>): void {
  const { key } = event;
  if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
  const menu = (event.target as HTMLElement).closest<HTMLElement>('[role=menu]');
  if (!menu) return;
  const rows = menuRows(menu);
  if (!rows.length) return;
  event.preventDefault();
  const here = rows.indexOf(document.activeElement as HTMLElement);
  const to =
    key === 'Home'
      ? 0
      : key === 'End'
        ? rows.length - 1
        : key === 'ArrowDown'
          ? (here + 1) % rows.length
          : (here <= 0 ? rows.length : here) - 1;
  rows[to]?.focus();
}
