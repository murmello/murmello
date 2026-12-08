import type { Appearance } from '../../shell/bridge.ts';
import { shell } from './shell.ts';

/** What the page tells the rest of itself when its colours changed, by the system or by the person. */
const CHANGED = 'murmello:theme';

/** Puts a theme on the page: the system's own, or light or dark whatever the system says. In the Mac app the window
 *  around the page is told too, so its own ground and its menus match. */
export function applyTheme(theme: Appearance): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  void shell()?.setAppearance(theme);
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls `changed` whenever the page's colours change; the answer stops it. */
export function onThemeChange(changed: () => void): () => void {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  system.addEventListener('change', changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    system.removeEventListener('change', changed);
    window.removeEventListener(CHANGED, changed);
  };
}

/** A colour of the look as the page draws it right now, whichever theme is on: `--term`, say, as `rgb(…)`. */
export function colourOf(token: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${token})`;
  probe.hidden = true;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}
