const GAP = 6;
const EDGE = 8;
const MIDDLE = 0.2;

export function placeBy(list: HTMLElement, anchor: Element): void {
  const from = anchor.getBoundingClientRect();
  const around = (anchor.closest('.float') ?? anchor).getBoundingClientRect();
  list.style.maxHeight = '';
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

export function showAsPopover(list: HTMLElement, shown: boolean): void {
  if (typeof list.showPopover !== 'function') return;
  const up = list.matches(':popover-open');
  if (shown && !up) list.showPopover();
  if (!shown && up) list.hidePopover();
}

export function placeBeside(list: HTMLElement, row: DOMRect, first: DOMRect, room: number, up = false): void {
  const size = { width: list.offsetWidth, height: list.offsetHeight };
  const right = first.right + 4;
  list.style.left = `${Math.round(right + size.width <= window.innerWidth - room ? right : Math.max(room, first.left - 4 - size.width))}px`;
  const top = up ? row.bottom + 6 - size.height : row.top - 6;
  list.style.top = `${Math.round(Math.max(room, Math.min(top, window.innerHeight - size.height - room)))}px`;
}
