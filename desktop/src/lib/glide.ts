import { flushSync } from 'react-dom';

/**
 * Makes a change to the page as one the screen glides through. The screen keeps a picture of the page as it was, the
 * change is made and drawn whole at once, and the screen then moves from the one picture to the other by itself: how,
 * for each thing that has a `view-transition-name`, is said in `design/app.css`. Nothing is laid out or painted again
 * while it moves, so it stays smooth however much the change draws. Where the screen can't do this, or the person asked
 * for less motion, the change is simply made.
 */
export function glided(change: () => void): void {
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    change();
    return;
  }
  // Drawn before the screen takes its second picture: the page's parts that follow the change are made at once.
  document.startViewTransition(() => flushSync(change));
}
