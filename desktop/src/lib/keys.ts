import type { Command } from '../../shell/bridge.ts';
import { usesCommandKey } from './shell.ts';

const letters: Record<string, Command> = {
  b: 'toggle-sidebar',
  j: 'toggle-utility',
  k: 'find',
  n: 'new-agent',
  ',': 'settings',
  '[': 'back',
  ']': 'forward',
};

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
  | 'show-computer'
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
  u: 'show-computer',
  p: 'show-pr',
  i: 'show-issues',
  k: 'show-workspace',
  enter: 'full-size',
};

export interface Keys {
  command(command: Command): void;
  tab(place: number): void;
  page(key: PageKey): boolean;
}

export function keyOf(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  commandKey: boolean,
): Command | number | PageKey | null {
  const key = event.key.toLowerCase();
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

export const shortcut = (key: string): string => (usesCommandKey() ? `⌘${key}` : `Ctrl ${key}`);
export const shiftedShortcut = (key: string): string => (usesCommandKey() ? `⇧⌘${key}` : `Ctrl Shift ${key}`);
