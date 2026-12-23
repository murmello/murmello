export type ComputerNow = 'working' | 'asking' | 'paused' | 'stopped' | 'resting';

export interface AllowedApp {
  id: string;
  name: string;
  until: number | null;
}

export interface ComputerAgent {
  id: string;
  on: boolean;
  able: boolean;
  linked: boolean;
}

export interface ComputerAccess {
  on: boolean;
  available: boolean;
  permissions: { accessibility: boolean; screen: boolean } | null;
  apps: AllowedApp[];
  agents: ComputerAgent[];
}

export type Permission = 'accessibility' | 'screen';

export interface ComputerWindow {
  app: string;
  title: string;
  width: number;
  height: number;
  radius: number;
}

export interface ComputerStep {
  n: number;
  at: number;
  app: string;
  kind: string;
  what: string;
  value: string | null;
}

export interface ComputerLive {
  on: boolean;
  allowed: boolean;
  available: boolean;
  linked: boolean;
  running: boolean;
  state: ComputerNow | null;
  window: ComputerWindow | null;
  pointer: { x: number; y: number } | null;
  asking: { id: number; app: string } | null;
}

export interface ComputerWatcher {
  live(now: ComputerLive): void;
  steps(more: ComputerStep[], first: boolean): void;
  pointer(x: number, y: number, press: boolean): void;
  picture(jpeg: Blob): void;
  lost(): void;
}

export type ComputerAct = 'stop' | 'continue' | 'pause' | 'resume' | 'show';
export type ComputerAnswer = 'hour' | 'always' | 'no';

export interface ComputerSource {
  read(machine: string): Promise<ComputerAccess>;
  allow(machine: string, on: boolean): Promise<ComputerAccess>;
  permit(machine: string, permission: Permission): Promise<ComputerAccess>;
  forget(machine: string, app: string): Promise<void>;
  allowAgent(agent: string, on: boolean): Promise<void>;
  act(agent: string, act: ComputerAct): Promise<void>;
  answer(agent: string, id: number, answer: ComputerAnswer): Promise<void>;
  watch(agent: string, watcher: ComputerWatcher): () => void;
}

export const KEPT_STEPS = 200;

const same = (a: ComputerStep, b: ComputerStep) =>
  a.app === b.app && a.kind === b.kind && a.what === b.what && a.value === b.value;

export interface StepRow {
  step: ComputerStep;
  times: number;
}

export interface StepGroup {
  app: string;
  rows: StepRow[];
}

export function groupSteps(steps: ComputerStep[]): StepGroup[] {
  const groups: StepGroup[] = [];
  for (const step of steps) {
    let group = groups.at(-1);
    if (!group || (step.app && group.app !== step.app)) {
      group = { app: step.app, rows: [] };
      groups.push(group);
    }
    const last = group.rows.at(-1);
    if (last && same(last.step, step)) last.times += 1;
    else group.rows.push({ step, times: 1 });
  }
  return groups;
}

const KEY_SIGNS: Record<string, string> = {
  cmd: '⌘',
  command: '⌘',
  meta: '⌘',
  shift: '⇧',
  opt: '⌥',
  option: '⌥',
  alt: '⌥',
  ctrl: '⌃',
  control: '⌃',
  return: '↩',
  enter: '↩',
  tab: '⇥',
  escape: 'esc',
  delete: '⌫',
  backspace: '⌫',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  space: 'space',
};

export function keySigns(keys: string): string {
  return keys
    .split(' ')
    .map((chord) =>
      chord
        .split('+')
        .map((key) => KEY_SIGNS[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key))
        .join(''),
    )
    .join(' ');
}

export interface StepWords {
  icon: string;
  says: string;
  first?: string | undefined;
  joint?: string;
  second?: string | undefined;
}

export function stepWords(step: ComputerStep): StepWords {
  const what = step.what || undefined;
  const value = step.value ?? undefined;
  switch (step.kind) {
    case 'open':
      return { icon: 'open', says: 'Opened', first: step.app };
    case 'look':
      return { icon: 'eye', says: what ? 'Looked for' : 'Read the window', first: what };
    case 'read':
      return { icon: 'eye', says: 'Read', first: what };
    case 'press':
      return { icon: 'cursor', says: 'Pressed', first: what };
    case 'open_item':
      return { icon: 'open', says: 'Opened', first: what };
    case 'tick':
      return { icon: 'check', says: 'Ticked', first: what };
    case 'untick':
      return { icon: 'minus', says: 'Unticked', first: what };
    case 'fill':
      return { icon: 'edit', says: 'Filled', first: what, joint: 'with', second: value };
    case 'type':
      return { icon: 'edit', says: 'Typed', first: value, joint: 'in', second: what };
    case 'key':
      return { icon: 'return', says: 'Pressed', first: what ? keySigns(what) : undefined };
    case 'choose':
      return { icon: 'down', says: 'Chose', first: value, joint: 'in', second: what };
    case 'menu':
      return { icon: 'list', says: 'Chose', first: what };
    case 'replace':
      return { icon: 'edit', says: 'Changed', first: what, joint: 'to', second: value };
    case 'click':
      return { icon: 'cursor', says: 'Clicked at', first: what };
    case 'scroll':
      return { icon: 'down', says: what ? 'Scrolled to' : 'Scrolled', first: what };
    case 'wait':
      return { icon: 'pause', says: 'Waited for', first: what };
    case 'picture':
      return { icon: 'camera', says: 'Took a picture of the window' };
    case 'stopped':
      return { icon: 'stop', says: 'Stopped by you' };
    case 'failed':
      return { icon: 'x', says: 'Couldn’t go on:', first: what };
    default:
      return { icon: 'cursor', says: step.kind, first: what };
  }
}
