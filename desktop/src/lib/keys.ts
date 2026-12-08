import type { Command } from '../../shell/bridge.ts';
import { usesCommandKey } from './shell.ts';

/** The app's own keys: ⌘ on a Mac, Ctrl elsewhere, with a letter for a command or a digit for a tab of the utility
 *  island; with Shift too, or Control and Tab, for the agent's page's own keys (`PageKey`). A key acted on here is
 *  taken, so the shell's menu doesn't act on it a second time; a page key nothing could act on is left to the menu
 *  (⌘W with no tab to close closes the window). */

const letters: Record<string, Command> = {
  b: 'toggle-sidebar',
  j: 'toggle-utility',
  i: 'toggle-info',
  k: 'find',
  n: 'new-agent',
  ',': 'settings',
  '[': 'back',
  ']': 'forward',
};

/** The agent's page's keys, as the Mac app had them: a new shell in a Terminal tab of its own (⌘T), the tab in front
 *  closed (⌘W), the next or the last tab (⌃Tab, ⌃⇧Tab), the agent beside the others (⌘\), the utility
 *  island alone on the stage (⇧⌘↩), Files' search (⇧⌘F), a tool's tab (Changes ⇧⌘G, Web ⇧⌘B, Pull request ⇧⌘P,
 *  Issues ⇧⌘I, the Workspace agent ⇧⌘K); and from anywhere Needs you (⇧⌘Y), Agent profiles (⇧⌘L) and Machines (⇧⌘M). */
export type PageKey =
  | 'new-shell'
  | 'close-tab'
  | 'next-tab'
  | 'previous-tab'
  | 'full-size'
  | 'find-files'
  | 'machines'
  | 'needs-you'
  | 'profiles'
  | 'show-changes'
  | 'show-web'
  | 'show-pr'
  | 'show-issues'
  | 'show-workspace';

const plain: Record<string, PageKey> = { t: 'new-shell', w: 'close-tab' };
const shifted: Record<string, PageKey> = {
  f: 'find-files',
  m: 'machines',
  y: 'needs-you',
  l: 'profiles',
  g: 'show-changes',
  b: 'show-web',
  p: 'show-pr',
  i: 'show-issues',
  k: 'show-workspace',
  enter: 'full-size',
};

export interface Keys {
  command(command: Command): void;
  /** The utility island's tab at this place, counted from 1. */
  tab(place: number): void;
  /** One of the agent page's keys: whether it was acted on. */
  page(key: PageKey): boolean;
}

/** What a key press asks for, or null when it is not one of the app's keys. */
export function keyOf(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  commandKey: boolean,
): Command | number | PageKey | null {
  const key = event.key.toLowerCase();
  // Control and Tab is Control's on every machine: the next tab, or with Shift the last one.
  if (key === 'tab' && event.ctrlKey && !event.metaKey && !event.altKey)
    return event.shiftKey ? 'previous-tab' : 'next-tab';
  const held = commandKey ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!held || event.altKey) return null;
  if (event.shiftKey) return shifted[key] ?? null;
  if (/^[1-9]$/.test(key)) return Number(key);
  return letters[key] ?? plain[key] ?? null;
}

const pageKeys = new Set<string>([...Object.values(plain), ...Object.values(shifted), 'next-tab', 'previous-tab']);
const isPageKey = (asked: Command | PageKey): asked is PageKey => pageKeys.has(asked);

export function installKeys(keys: Keys): () => void {
  const commandKey = usesCommandKey();
  const pressed = (event: KeyboardEvent) => {
    const asked = keyOf(event, commandKey);
    if (asked === null) return;
    if (typeof asked === 'number') keys.tab(asked);
    else if (isPageKey(asked)) {
      if (!keys.page(asked)) return;
    } else keys.command(asked);
    event.preventDefault();
  };
  window.addEventListener('keydown', pressed);
  return () => window.removeEventListener('keydown', pressed);
}

/** A shortcut as a person reads it: "⌘B" on a Mac, "Ctrl B" elsewhere. */
export const shortcut = (key: string): string => (usesCommandKey() ? `⌘${key}` : `Ctrl ${key}`);
/** The same with Shift: "⇧⌘M", "Ctrl Shift M". */
export const shiftedShortcut = (key: string): string => (usesCommandKey() ? `⇧⌘${key}` : `Ctrl Shift ${key}`);
