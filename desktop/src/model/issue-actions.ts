import { createStore } from './store.ts';

/**
 * What an issue can be given to an agent for: Work on it, Plan, Review and the like. Each is a name, a glyph and the
 * instructions the agent reads after the issue itself. They are the zones an issue dragged over a conversation can be
 * dropped on and the choices under the Issues tab's Give to, in this order. The person's own, kept on this computer
 * and changed in Settings; the built-in ones are where they start, and can be changed or removed like any other.
 */
export interface IssueAction {
  id: string;
  name: string;
  icon: string;
  /** What the agent is told to do with the issue. */
  prompt: string;
}

export const BUILT_IN: readonly IssueAction[] = [
  {
    id: 'work',
    name: 'Work on it',
    icon: 'play',
    prompt:
      'Work on this issue. Read it and the code it touches before changing anything, make the change it asks for, and check that what you changed still builds. When you are done, tell me what you changed, what you left out and what you could not check.',
  },
  {
    id: 'plan',
    name: 'Plan',
    icon: 'list',
    prompt:
      'Plan this issue; do not change any code yet. Read the code it touches, then give me the steps you would take in order, the files each one changes, what could go wrong, and the questions only I can answer.',
  },
  {
    id: 'review',
    name: 'Review',
    icon: 'eye',
    prompt:
      'Review the work done for this issue; do not change any code. Compare the changes in this folder and the commits on its branch with what the issue asks for, and tell me what is missing, what is wrong and what is risky, the most serious first.',
  },
  {
    id: 'investigate',
    name: 'Investigate',
    icon: 'search',
    prompt:
      'Investigate this issue; do not change any code. Find where it comes from in the code, say what you checked and how sure you are, and tell me the smallest change that would settle it.',
  },
];

/** The glyphs an action can take. */
export const ACTION_ICONS: readonly { id: string; name: string }[] = [
  { id: 'play', name: 'Play' },
  { id: 'list', name: 'List' },
  { id: 'eye', name: 'Eye' },
  { id: 'search', name: 'Magnifier' },
  { id: 'edit', name: 'Pencil' },
  { id: 'check', name: 'Tick' },
  { id: 'code', name: 'Code' },
  { id: 'branch', name: 'Branch' },
  { id: 'pr', name: 'Pull request' },
  { id: 'chat', name: 'Speech' },
  { id: 'terminal', name: 'Terminal' },
  { id: 'issues', name: 'Issue' },
];

/** The most actions kept: more zones than this are too small to drop on in a narrow conversation. */
export const MOST = 8;
const NAME_LENGTH = 40;
const PROMPT_LENGTH = 4000;

const KEY = 'murmello.issue-actions.1';

function actionFrom(value: unknown): IssueAction | null {
  if (!value || typeof value !== 'object') return null;
  const kept = value as Record<string, unknown>;
  if (typeof kept.id !== 'string' || !kept.id) return null;
  return {
    id: kept.id,
    name: typeof kept.name === 'string' ? kept.name.slice(0, NAME_LENGTH) : '',
    icon: ACTION_ICONS.some((each) => each.id === kept.icon) ? (kept.icon as string) : 'issues',
    prompt: typeof kept.prompt === 'string' ? kept.prompt.slice(0, PROMPT_LENGTH) : '',
  };
}

/** The actions as kept, each id once; the built-in ones where nothing usable is kept. */
function actionsFrom(value: unknown): IssueAction[] {
  if (!Array.isArray(value)) return [...BUILT_IN];
  const seen = new Set<string>();
  const kept = value.flatMap((each) => {
    const action = actionFrom(each);
    if (!action || seen.has(action.id)) return [];
    seen.add(action.id);
    return [action];
  });
  return kept.length ? kept.slice(0, MOST) : [...BUILT_IN];
}

function read(): IssueAction[] {
  try {
    return actionsFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return [...BUILT_IN];
  }
}

export const issueActions = createStore<IssueAction[]>(read());

/** Changes the actions; kept at once. */
function set(change: (now: IssueAction[]) => IssueAction[]): void {
  issueActions.set((now) => actionsFrom(change(now)));
  try {
    localStorage.setItem(KEY, JSON.stringify(issueActions.get()));
  } catch {
    // Not kept: they hold until the page closes.
  }
}

export const changeAction = (id: string, change: Partial<Omit<IssueAction, 'id'>>) =>
  set((now) => now.map((each) => (each.id === id ? { ...each, ...change } : each)));

/** A new action at the end, empty for the person to fill in. Its id, or null where there are as many as are kept. */
export function addAction(): string | null {
  if (issueActions.get().length >= MOST) return null;
  const id = `own-${Math.random().toString(36).slice(2, 8)}`;
  set((now) => [...now, { id, name: '', icon: 'issues', prompt: '' }]);
  return id;
}

/** Removes an action; the last one stays, so an issue can always be given. */
export const removeAction = (id: string) => set((now) => (now.length > 1 ? now.filter((each) => each.id !== id) : now));

/** Moves an action one place earlier (`by` -1) or later (1): the order the zones and the choices are in. */
export function moveAction(id: string, by: -1 | 1): void {
  set((now) => {
    const from = now.findIndex((each) => each.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= now.length) return now;
    const moved = [...now];
    [moved[from], moved[to]] = [moved[to] as IssueAction, moved[from] as IssueAction];
    return moved;
  });
}

/** The built-in actions again, as they came: the person's own are let go of. */
export const restoreActions = () => set(() => [...BUILT_IN]);

/** Whether the actions are the built-in ones, unchanged. */
export const areBuiltIn = (actions: readonly IssueAction[]) =>
  actions.length === BUILT_IN.length &&
  actions.every((each, at) => {
    const built = BUILT_IN[at];
    return (
      built?.id === each.id && built.name === each.name && built.icon === each.icon && built.prompt === each.prompt
    );
  });

/** An action's name as shown: one not named yet still says something. */
export const actionName = (action: Pick<IssueAction, 'name'>) => action.name.trim() || 'Untitled';

/** An action's instructions on one line, for the few lines under its name where it is offered. */
export const actionBrief = (action: Pick<IssueAction, 'prompt'>) =>
  action.prompt.replace(/\s+/g, ' ').trim() || 'The issue alone, with no instructions.';
