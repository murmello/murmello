export const SWIPE_DISTANCE = 140;
const SWEEP_GAP = 160;

function scrollsSideways(target: EventTarget | null): boolean {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
}

export function installSwipe(went: (way: 'back' | 'forward') => void): () => void {
  let across = 0;
  let down = 0;
  let last = 0;
  let spent = false;
  let theirs = false;
  const wheel = (event: WheelEvent) => {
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
