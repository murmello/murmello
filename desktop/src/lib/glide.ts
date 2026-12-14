import { flushSync } from 'react-dom';

export function glided(change: () => void): void {
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    change();
    return;
  }
  document.startViewTransition(() => flushSync(change));
}
