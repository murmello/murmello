import type { KeyboardEvent } from 'react';

export const MENU_ROWS = '[role^=menuitem]:not(:disabled)';

export const menuRows = (menu: HTMLElement): HTMLElement[] =>
  [...menu.querySelectorAll<HTMLElement>(MENU_ROWS)].filter(
    (row) => row.closest('[role=menu]') === menu && row.getClientRects().length > 0,
  );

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
