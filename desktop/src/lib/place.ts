/** How far a list stands from what it opened from, and the least it keeps from the window's edges. */
const GAP = 6;
const EDGE = 8;
/** How far either side of the window's middle, as a share of its width, a control counts as near the middle. */
const MIDDLE = 0.2;

/** Puts a list that floats above everything by the control it opened from. Up and down: under it, or over it when
 *  there is no room under, always a small gap away, from the bar the control sits in where it sits in one, so a list
 *  never touches its bar; a list longer than the room on either side goes on the roomier one and scrolls inside it.
 *  Across: its edge lines up with one of the control's edges. Near the window's sides it opens towards the middle: the
 *  left edge in the window's left half, the right in its right half. Near the middle, where either way would do, it
 *  opens outwards, away from the middle, when it fits that way, so it covers less of the window's middle; it never
 *  passes the window's edge. The list has to be showing when this is called, or it has no size to place. */
export function placeBy(list: HTMLElement, anchor: Element): void {
  const from = anchor.getBoundingClientRect();
  const around = (anchor.closest('.float') ?? anchor).getBoundingClientRect();
  list.style.maxHeight = '';
  // Its own size, not as drawn: a list is placed as it opens, while it still grows into view from a little smaller.
  const size = { width: list.offsetWidth, height: list.offsetHeight };
  const under = window.innerHeight - around.bottom - GAP - EDGE;
  const over = around.top - GAP - EDGE;
  const below = size.height <= under || under >= over;
  const height = Math.min(size.height, Math.max(below ? under : over, 0));
  if (height < size.height) list.style.maxHeight = `${Math.floor(height)}px`;
  const centre = from.left + from.width / 2;
  const middle = window.innerWidth / 2;
  const leftHalf = centre <= middle;
  const outward = leftHalf ? from.right - size.width : from.left;
  const fitsOutward = leftHalf ? outward >= EDGE : outward + size.width <= window.innerWidth - EDGE;
  const nearMiddle = Math.abs(centre - middle) <= window.innerWidth * MIDDLE;
  const left = nearMiddle && fitsOutward ? outward : leftHalf ? from.left : from.right - size.width;
  list.style.left = `${Math.round(Math.max(EDGE, Math.min(left, window.innerWidth - size.width - EDGE)))}px`;
  list.style.top = `${Math.round(below ? around.bottom + GAP : around.top - GAP - height)}px`;
}

/** Shows or puts away a list kept as a popover, where the platform has them. */
export function showAsPopover(list: HTMLElement, shown: boolean): void {
  if (typeof list.showPopover !== 'function') return;
  const up = list.matches(':popover-open');
  if (shown && !up) list.showPopover();
  if (!shown && up) list.hidePopover();
}

/** Puts a second list beside the row of a first one that it opened from: to the right of the first list, or to its
 *  left when there is no room to the right, never off the window. It grows the way the first list did: from the row's
 *  top down for a list that opened downwards, from the row's bottom up for one that opened upwards (`up`), so its
 *  first or last row sits level with the row it opened from. */
export function placeBeside(list: HTMLElement, row: DOMRect, first: DOMRect, room: number, up = false): void {
  const size = { width: list.offsetWidth, height: list.offsetHeight };
  const right = first.right + 4;
  list.style.left = `${Math.round(right + size.width <= window.innerWidth - room ? right : Math.max(room, first.left - 4 - size.width))}px`;
  const top = up ? row.bottom + 6 - size.height : row.top - 6;
  list.style.top = `${Math.round(Math.max(room, Math.min(top, window.innerHeight - size.height - room)))}px`;
}
