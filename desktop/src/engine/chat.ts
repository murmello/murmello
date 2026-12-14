import { allows, type Conversation, type Item, type TurnUsage } from '@murmello/client';
import { took } from '../lib/time.ts';
import { lineDiff } from '../model/linediff.ts';
import type {
  Answer,
  ChangedInTurn,
  Entry,
  RuntimeCommand,
  Conversation as Shown,
  Step,
  SubagentView,
} from '../model/types.ts';
import { conversationWords } from '../model/words.ts';

type ToolItem = Extract<Item, { kind: 'step' }>;

const worked = new WeakMap<object, Pick<Step, 'added' | 'removed' | 'diff'>>();

function changesOf(edits: ToolItem['edits']): Pick<Step, 'added' | 'removed' | 'diff'> {
  if (!edits?.length) return { added: 0, removed: 0 };
  const kept = worked.get(edits);
  if (kept) return kept;
  let added = 0,
    removed = 0;
  const diff = edits.map((edit) => {
    const made = lineDiff(edit.before, edit.after);
    added += made.added;
    removed += made.removed;
    return { path: edit.path, rows: made.rows };
  });
  const changes = { added, removed, diff };
  worked.set(edits, changes);
  return changes;
}

function same(a: unknown, b: unknown, depth: number): boolean {
  if (a === b) return true;
  if (depth <= 0 || typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((each, at) => same(each, b[at], depth - 1));
  const mine = Object.keys(a);
  return (
    mine.length === Object.keys(b).length &&
    mine.every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], depth - 1))
  );
}

const shown = new WeakMap<Conversation, Entry[]>();

function keeping(conversation: Conversation, entries: Entry[]): Entry[] {
  const before = shown.get(conversation);
  if (before) {
    const was = new Map(before.map((entry) => [entry.id, entry]));
    for (const [at, entry] of entries.entries()) {
      const old = was.get(entry.id);
      if (!old) continue;
      const now = 'at' in entry && 'at' in old ? { ...entry, at: old.at } : entry;
      if (same(old, now, 5)) entries[at] = old;
    }
  }
  shown.set(conversation, entries);
  return entries;
}

function subagentOf(said: Extract<Item, { kind: 'subagent' }>['subagent']): SubagentView {
  const state = said.state === 'done' || said.state === 'failed' || said.state === 'stopped' ? said.state : 'running';
  const at = (when: string | undefined) => (when ? Date.parse(when) || null : null);
  return {
    id: said.id,
    task: said.task,
    type: said.type ?? null,
    state,
    step: said.step ?? null,
    result: said.result ?? null,
    startedAt: at(said.startedAt) ?? Date.now(),
    endedAt: at(said.endedAt),
  };
}

function stepKind(tool: string): Step['kind'] {
  if (['edit', 'write', 'delete', 'move'].includes(tool)) return 'edit';
  if (['read', 'search', 'fetch', 'think'].includes(tool)) return 'read';
  return 'run';
}

function answerOf(item: Extract<Item, { kind: 'approval' }>): Answer | null {
  if (!item.answered) return null;
  const picked = item.approval.options.find((option) => option.id === item.answered?.option);
  if (!picked || !allows(picked)) return 'deny';
  return picked.kind === 'allow_always' ? 'always' : 'once';
}

function choiceOf(item: Extract<Item, { kind: 'approval' }>, question: string): string | null {
  const answered = item.answered;
  if (!answered) return null;
  const given = answered.answers?.[question]?.[0];
  if (given) return given;
  if (answered.option === 'skip') return 'Skipped';
  return item.approval.options.find((option) => option.id === answered.option)?.label ?? answered.option;
}

function questionOf(item: Extract<Item, { kind: 'approval' }>, at: number): Entry {
  const approval = item.approval;
  const asked = approval.questions?.[0];
  if (asked) {
    return {
      kind: 'choice',
      id: approval.id,
      title: asked.text,
      options: asked.choices.map((choice) => choice.label),
      answer: choiceOf(item, asked.id),
      at,
    };
  }
  const always = approval.options.find((option) => option.kind === 'allow_always');
  return {
    kind: 'ask',
    id: approval.id,
    title: approval.title,
    command: approval.detail ?? '',
    where: '',
    always: always?.label ?? '',
    answer: answerOf(item),
    at,
  };
}

const running = (step: ToolItem) => step.status === 'running' || step.status === 'pending';
const edits = (step: ToolItem) => ['edit', 'write', 'delete', 'move'].includes(step.tool);
const firstLine = (text: string) => (text.split('\n').find((line) => line.trim()) ?? text).trim();
const turn = (items: Item[]) => items.slice(items.map((item) => item.kind).lastIndexOf('user') + 1);

function subjectOf(title: string): string | undefined {
  let text = title.trim();
  const aside = text.indexOf('  ');
  if (aside >= 0) text = text.slice(0, aside);
  const verbs = [
    'Run',
    'Running',
    'Ran',
    'Execute',
    'Read',
    'Reading',
    'Edit',
    'Editing',
    'Edited',
    'Write',
    'Writing',
    'Wrote',
    'Create',
    'Delete',
    'Deleting',
    'Move',
    'Moving',
    'Search',
    'Searching',
    'Searched',
    'Find',
    'Fetch',
    'Fetching',
    'Fetched',
    'grep',
    'rg',
  ];
  const space = text.indexOf(' ');
  if (space > 0 && verbs.includes(text.slice(0, space))) text = text.slice(space + 1).trim();
  else if (verbs.includes(text)) return undefined;
  if (text.length > 2 && text.startsWith('`') && text.endsWith('`')) text = text.slice(1, -1);
  return text.trim() || undefined;
}

function filesCount(text: string): number | undefined {
  const words = text.split(' ').filter(Boolean);
  return words.length === 2 && words[1] === 'files' && /^\d+$/.test(words[0]!) ? Number(words[0]) : undefined;
}

function path(verb: string, subject: string | undefined): string {
  const count = subject ? filesCount(subject) : undefined;
  if (count !== undefined) return `${verb} ${count} files`;
  if (!subject) return `${verb} a file`;
  const name =
    subject
      .replace(/\s+\([^)]*\)$/, '')
      .split('/')
      .at(-1) ?? '';
  return name ? `${verb} ${name}` : `${verb} a file`;
}

function pattern(text: string): string {
  for (const quote of ['"', "'", '`']) {
    const parts = text.split(quote);
    if (parts.length >= 3 && parts[1]) return parts[1];
  }
  return text;
}

function toolWords(step: ToolItem): string {
  const subject = subjectOf(step.title);
  switch (step.tool) {
    case 'execute':
      return subject ? `Running ${firstLine(subject)}` : 'Running a command';
    case 'edit':
    case 'write':
      return path('Editing', subject);
    case 'delete':
      return path('Deleting', subject);
    case 'move':
      return path('Moving', subject);
    case 'read':
      return path('Reading', subject);
    case 'search':
      return subject ? `Searching for ${firstLine(pattern(subject))}` : 'Searching';
    case 'fetch': {
      if (!subject) return 'Fetching a page';
      try {
        const url = new URL(subject);
        if (url.protocol.startsWith('http') && url.hostname) return `Fetching ${url.hostname}`;
      } catch {}
      return `Searching the web for ${firstLine(subject)}`;
    }
    case 'think':
      return 'Thinking…';
    default:
      return subject ? `Using ${firstLine(subject)}` : 'Using a tool';
  }
}

function doing(items: Item[], writing: boolean): string {
  const now = turn(items).filter((item): item is ToolItem => item.kind === 'step' && running(item));
  if (now.length > 1) {
    if (now.every((step) => step.tool === 'read')) return `Reading ${now.length} files`;
    if (now.every(edits)) return `Editing ${now.length} files`;
  }
  if (now.length) return toolWords(now.at(-1)!);
  return writing ? 'Writing a reply…' : 'Thinking…';
}

function spentWords(usage: TurnUsage): string {
  return usage.durationMs !== undefined ? took(usage.durationMs) : '';
}

const BOOKKEEPING = new Set([
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
  'TaskGet',
  'TodoWrite',
  'ToolSearch',
  'Skill',
  'mcp__murmello__widget_guide',
]);

function rewoundWords(item: Extract<Item, { kind: 'rewound' }>): string {
  if (item.files === 'kept') return 'Rewound to here · files left as they are';
  if (item.files === 'unavailable') return 'Rewound to here · its files couldn’t be restored';
  if (!item.changed) return 'Rewound to here';
  return `Rewound to here · ${item.changed === 1 ? '1 file' : `${item.changed} files`} restored`;
}

function commandEntry(item: { id: number; name: string; text: string }): Entry {
  const text = item.text.trim();
  if (!text.includes('\n') && /isn[’']t (available in this environment|offered in Murmello)/i.test(text))
    return { kind: 'notice', id: `k${item.id}`, text };
  return { kind: 'command', id: `k${item.id}`, name: item.name, text: item.text };
}

export function conversationOf(conversation: Conversation, now = Date.now()): Shown {
  const entries: Entry[] = [];
  let steps: Step[] | null = null;
  const changed = new Map<string, ChangedInTurn>();
  const sayChanged = (id: string) => {
    if (changed.size) entries.push({ kind: 'changed', id, files: [...changed.values()] });
    changed.clear();
  };
  let reply = -1;
  const sayLast = () => {
    const said = entries[reply];
    if (said?.kind === 'say') entries[reply] = { ...said, last: true };
    reply = -1;
  };
  for (const item of conversation.items) {
    if (item.kind === 'step' && item.name && BOOKKEEPING.has(item.name)) continue;
    if (item.kind === 'user') changed.clear();
    if (item.kind === 'turn') {
      steps = null;
      sayChanged(`c${item.id}`);
    }
    if (item.kind === 'step' && item.widget) {
      steps = null;
      entries.push({ kind: 'widget', id: `w${item.id}`, title: item.widget.title, code: item.widget.code });
      continue;
    }
    if (item.kind === 'step') {
      const said = item.summary || item.title;
      const label = item.edits?.length ? said.replace(/\s+\+\d+\s+[−-]\d+$/, '') : said;
      const step: Step = {
        kind: stepKind(item.tool),
        label,
        code: item.command || (item.title && item.title !== label ? item.title : null),
        detail: item.detail ?? null,
        ...changesOf(item.edits),
        ...(running(item) ? { running: true } : {}),
        ...(item.status === 'failed' || (item.exitCode !== undefined && item.exitCode !== 0) ? { failed: true } : {}),
        ...(item.exitCode !== undefined ? { exitCode: item.exitCode } : {}),
        ...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {}),
        ...(item.paths?.length ? { paths: item.paths } : {}),
        ...(item.published?.length ? { published: item.published } : {}),
      };
      for (const [at, each] of (step.diff ?? []).entries()) {
        const file = changed.get(each.path) ?? { path: each.path, added: 0, removed: 0, changes: [], edits: [] };
        const asked = item.edits?.[at];
        if (asked) file.edits.push({ before: asked.before, after: asked.after });
        const counted = each.rows ?? [];
        file.added += counted.filter((row) => row.kind === 'add').length;
        file.removed += counted.filter((row) => row.kind === 'del').length;
        file.changes.push(each.rows);
        changed.set(each.path, file);
      }
      if (steps) steps.push(step);
      else {
        steps = [step];
        entries.push({ kind: 'steps', id: `s${item.id}`, steps });
      }
      continue;
    }
    steps = null;
    if (item.kind === 'user') {
      sayLast();
      entries.push({
        kind: 'mine',
        id: `u${item.id}`,
        text: item.text,
        ...(item.from ? { from: item.from.name } : {}),
        ...(item.mark ? { event: item.id } : {}),
      });
    } else if (item.kind === 'message') {
      reply = entries.length;
      entries.push({
        kind: 'say',
        id: `m${item.id}`,
        text: item.text,
        streaming: false,
        ...(item.mark ? { event: item.id } : {}),
      });
    } else if (item.kind === 'approval') entries.push(questionOf(item, now));
    else if (item.kind === 'thought') {
      if (item.text.trim()) entries.push({ kind: 'thought', id: `h${item.id}`, text: item.text });
    } else if (item.kind === 'subagent')
      entries.push({ kind: 'subagent', id: `a${item.id}`, subagent: subagentOf(item.subagent) });
    else if (item.kind === 'turn') {
      sayLast();
      const text = spentWords(item.usage);
      if (text) entries.push({ kind: 'spent', id: `t${item.id}`, text });
    } else if (item.kind === 'command') entries.push(commandEntry(item));
    else if (item.kind === 'rewound') entries.push({ kind: 'notice', id: `r${item.id}`, text: rewoundWords(item) });
    else if (item.kind === 'cleared')
      entries.push({ kind: 'notice', id: `n${item.id}`, text: 'The conversation was cleared' });
    else if (item.code === 'runtime_not_signed_in') {
      const last = [...entries].reverse().find((entry) => entry.kind === 'mine');
      entries.push({
        kind: 'not-connected',
        id: `n${item.id}`,
        runtime: item.runtime ?? null,
        again: last?.kind === 'mine' ? last.text : null,
      });
    } else entries.push({ kind: 'notice', id: `n${item.id}`, text: item.text });
  }
  if (!conversation.working) sayLast();
  for (const [index, text] of conversation.outgoing.entries())
    entries.push({ kind: 'mine', id: `out${index}`, text, sending: true });
  if (conversation.streaming)
    entries.push({ kind: 'say', id: 'streaming', text: conversation.streaming, streaming: true });
  const commands = conversation.commands.map(
    (command): RuntimeCommand => ({
      name: command.name,
      description: command.description,
      ...(command.hint ? { hint: command.hint } : {}),
      ...(command.builtin ? { builtin: true } : {}),
      ...(command.aliases?.length ? { aliases: [...command.aliases] } : {}),
    }),
  );
  const working = conversation.working ? doing(conversation.items, !!conversation.streaming) : null;
  const failed = conversation.failure ?? conversation.refusal;
  const problem = failed ? conversationWords(failed) : undefined;
  return {
    entries: keeping(conversation, entries),
    working,
    ...(working && conversation.turnStarted ? { since: conversation.turnStarted } : {}),
    ...(problem ? { problem } : {}),
    ...(commands.length ? { commands } : {}),
    ...(conversation.queued.length ? { queued: [...conversation.queued] } : {}),
    ...(conversation.queue.length ? { handed: conversation.queue.map(({ id, text }) => ({ id, text })) } : {}),
    ...(conversation.rewinds ? { rewinds: true } : {}),
    ...(conversation.held ? { held: conversation.held } : {}),
    ...(conversation.earlier ? { earlier: true } : {}),
    ...(conversation.readingEarlier ? { readingEarlier: true } : {}),
    ...(conversation.models.length
      ? { models: conversation.models.map((model) => ({ id: model.id, name: model.name })) }
      : {}),
    ...(conversation.model ? { modelId: conversation.model } : {}),
    ...(conversation.efforts.length ? { efforts: conversation.efforts.map(({ id, name }) => ({ id, name })) } : {}),
    ...(conversation.effort ? { effortId: conversation.effort } : {}),
    fast: conversation.fast,
    ...(working && conversation.thinking ? { thinkingNow: conversation.thinking } : {}),
    ...(conversation.plan.length
      ? {
          plan: conversation.plan.map((entry) => ({
            text: entry.text,
            status:
              entry.status === 'completed' || entry.status === 'in_progress'
                ? (entry.status as 'completed' | 'in_progress')
                : ('pending' as const),
          })),
        }
      : {}),
    subagentsRunning: conversation.items
      .filter((item): item is Extract<Item, { kind: 'subagent' }> => item.kind === 'subagent')
      .map((item) => subagentOf(item.subagent))
      .filter((each) => each.state === 'running'),
    ...(conversation.usage ? { context: conversation.usage } : {}),
    tellsContext: conversation.tellsContext,
    ...(conversation.mcp ? { mcp: conversation.mcp } : {}),
    listsMcp: conversation.listsMcp,
    actsOnMcp: conversation.actsOnMcp,
    panels: conversation.panels,
    asides: conversation.asides,
    listsTasks: conversation.listsTasks,
    ...(conversation.tasks ? { tasks: [...conversation.tasks] } : {}),
  };
}
