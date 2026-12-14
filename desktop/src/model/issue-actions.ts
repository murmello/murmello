import { createStore } from './store.ts';

export interface IssueAction {
  id: string;
  name: string;
  icon: string;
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

function set(change: (now: IssueAction[]) => IssueAction[]): void {
  issueActions.set((now) => actionsFrom(change(now)));
  try {
    localStorage.setItem(KEY, JSON.stringify(issueActions.get()));
  } catch {}
}

export const changeAction = (id: string, change: Partial<Omit<IssueAction, 'id'>>) =>
  set((now) => now.map((each) => (each.id === id ? { ...each, ...change } : each)));

export function addAction(): string | null {
  if (issueActions.get().length >= MOST) return null;
  const id = `own-${Math.random().toString(36).slice(2, 8)}`;
  set((now) => [...now, { id, name: '', icon: 'issues', prompt: '' }]);
  return id;
}

export const removeAction = (id: string) => set((now) => (now.length > 1 ? now.filter((each) => each.id !== id) : now));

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

export const restoreActions = () => set(() => [...BUILT_IN]);

export const areBuiltIn = (actions: readonly IssueAction[]) =>
  actions.length === BUILT_IN.length &&
  actions.every((each, at) => {
    const built = BUILT_IN[at];
    return (
      built?.id === each.id && built.name === each.name && built.icon === each.icon && built.prompt === each.prompt
    );
  });

export const actionName = (action: Pick<IssueAction, 'name'>) => action.name.trim() || 'Untitled';

export const actionBrief = (action: Pick<IssueAction, 'prompt'>) =>
  action.prompt.replace(/\s+/g, ' ').trim() || 'The issue alone, with no instructions.';
