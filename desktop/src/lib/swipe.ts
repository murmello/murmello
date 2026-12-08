/** Two fingers swept sideways on a trackpad, as Safari and the Mac app read them: one sweep, mostly sideways, far enough,
 *  over nothing that scrolls sideways itself, goes back (to the right) or forward (to the left), once per sweep. */

/** How far a sweep goes, in the wheel's pixels, before it counts. */
export const SWIPE_DISTANCE = 140;
/** A pause this long between two wheel events ends a sweep. */
const SWEEP_GAP = 160;

/** Whether something under the pointer scrolls sideways, so the sweep is its own. */
function scrollsSideways(target: EventTarget | null): boolean {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
}

/** Reads sweeps from the page's wheel events; `went` is told `back` or `forward`. */
export function installSwipe(went: (way: 'back' | 'forward') => void): () => void {
  let across = 0;
  let down = 0;
  let last = 0;
  let spent = false;
  let theirs = false;
  const wheel = (event: WheelEvent) => {
    // A pinch is a zoom, and a mouse wheel scrolls in lines: neither is a sweep.
    if (event.ctrlKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return;
    if (event.timeStamp - last > SWEEP_GAP) {
      across = 0;
      down = 0;
      spent = false;
      theirs = scrollsSideways(event.target);
    }
    last = event.timeStamp;
    if (spent || theirs) return;
    across += event.deltaX;
    down += Math.abs(event.deltaY);
    if (Math.abs(across) < SWIPE_DISTANCE || Math.abs(across) < down * 2) return;
    spent = true;
    went(across < 0 ? 'back' : 'forward');
  };
  window.addEventListener('wheel', wheel, { passive: true });
  return () => window.removeEventListener('wheel', wheel);
}
