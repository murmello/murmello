import { type ConversationFeature, protocolVersion } from '@murmello/contract';
import type { EngineClient, Socket } from './engine.ts';
import { type Json, number, object, objects, record, string, strings } from './json.ts';
import type { Approval } from './types.ts';

/**
 * An agent's conversation (`GET /v1/agents/{id}/conversation`, the contract's protocol 1, specified at the top of
 * contract/src/conversation.ts): a `hello` with the last event this one has and the features it reads, then `state`,
 * `event`, `delta`, `progress`, `usage`, `task`, `mode`, `model`, `models`, `starting`, `unqueued` and `refused` in;
 * `prompt`, `steer`, `answer`, `mode`, `model`, `cancel`, `unqueue`, `send-now` and `rewind` out. It keeps the log as plain items, what is on its way, and what waits to be
 * sent, and connects again whenever the connection drops (the engine restarting closes it with 1012: at once).
 *
 * What it holds changes as frames come; `subscribe` is told after each change (once a frame while it catches up on a
 * long log). Refusals and failures are the engine's codes (`refusedCodes`), for the app to say in its own words.
 */

export type Option = Approval['options'][number];
export type Question = NonNullable<Approval['questions']>[number];
/** The answers to an approval's questions, each by its question's id. */
export type Answers = Record<string, string[]>;
export const allows = (option: Option) => option.kind.startsWith('allow');

/** A subagent the runtime started, as it is now. */
export type Subagent = {
  id: string;
  task: string;
  state: string;
  startedAt: string;
  tool?: string;
  parent?: string;
  type?: string;
  endedAt?: string;
  step?: string;
  result?: string;
};

/**
 * One thing the log says, by the number of its event (`id`). A `user` or `message` item's `mark` is the runtime's id for
 * that point of its session: present where the conversation can be rewound (`rewind`, from a `user` item) or forked there.
 */
export type Item =
  /** What the person said, or (with `from`) another agent on a board; `ids` are the message ids it was sent with. */
  | {
      id: number;
      kind: 'user';
      text: string;
      ids?: string[];
      from?: { agent: string; name: string; handle: string };
      mark?: string;
    }
  | { id: number; kind: 'message'; text: string; mark?: string }
  /** What one of the runtime's commands said back (`name` as typed, `/usage`), which no model wrote. */
  | { id: number; kind: 'command'; name: string; text: string }
  | { id: number; kind: 'thought'; text: string }
  /** A tool call (`step` is its id), its kind (`tool`: read, execute, …), and its input or output as bounded (`detail`). */
  | {
      id: number;
      kind: 'step';
      step: string;
      tool: string;
      title: string;
      summary: string;
      status: string;
      detail?: string;
      /** For a command it ran: the command, cut to its start; once it ended, its exit code and how long it took. */
      command?: string;
      exitCode?: number;
      durationMs?: number;
      /** The files it reads or changes, as absolute paths, where the runtime names them. */
      paths?: string[];
      /** The pages on the web it published, by address, where its result names them. */
      published?: string[];
      /** The runtime's own name for the tool (`Bash`, `Edit`, `mcp__server__tool`). */
      name?: string;
      /** A visual it showed the person (Murmello's `show_widget`): its name and its SVG or HTML. */
      widget?: { title: string; code: string };
      /** What an edit asked of a file, where the runtime says it (Claude Code's Edit, MultiEdit and Write): each text
       *  it put in place of another (`before` empty for a file written whole). */
      edits?: { path: string; before: string; after: string }[];
    }
  /** A turn that ended, and what it spent as its runtime said it. */
  | { id: number; kind: 'turn'; usage: TurnUsage }
  /** An approval, and once answered what with: an option's id (or words for an answer given another way), and for one
   *  that asked questions, each answer by its question's id (a secret one's never). */
  | {
      id: number;
      kind: 'approval';
      approval: Approval;
      answered?: { option: string; by?: string; answers?: Answers };
    }
  | { id: number; kind: 'subagent'; subagent: Subagent }
  /** The conversation was cleared here; what came before stays above it. */
  | { id: number; kind: 'cleared' }
  /** The conversation was taken back here to just before one of the person's messages: what came after that message is
   *  gone from the items. `files`: whether its files went back too (`restored`), were left (`kept`), or couldn't
   *  (`unavailable`); `changed`: how many went back. */
  | { id: number; kind: 'rewound'; files: 'restored' | 'kept' | 'unavailable'; changed?: number }
  | { id: number; kind: 'notice'; text: string; code?: string; runtime?: string };

/** What a turn spent: its tokens (the conversation's own), its cost (its subagents' included) and how long it took. */
export type TurnUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
  durationMs?: number;
  model?: string;
};

/** One of the coding agent's own `/` commands: `builtin` where it is the runtime's own, and the other names it answers
 *  to. */
export type Command = { name: string; description: string; hint?: string; builtin?: boolean; aliases?: string[] };

/** The panels a host shows (`askPanel`): what the runtime's own dialogs of those names show. */
export type PanelName =
  | 'usage'
  | 'status'
  | 'memory'
  | 'hooks'
  | 'skills'
  | 'permissions'
  | 'plugins'
  | 'sandbox'
  | 'output-styles';
/** One line of a panel: `meter` from 0 to 1 is drawn as a bar. */
export type PanelRow = { label: string; value?: string; note?: string; meter?: number; tone?: 'good' | 'warn' | 'bad' };
export type PanelSection = { title?: string; rows: PanelRow[] };
/** A panel as its host said it. */
export type Panel = { name: PanelName; sections: PanelSection[] };
/** Something the runtime runs in the background of the session: a shell command (`shell`), a subagent (`agent`). */
export type BackgroundTask = {
  id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  startedAt?: string;
  endedAt?: string;
  /** Its last lines, where the runtime says them. */
  output?: string;
};

/** What an edit tool asked of a file, from its input as Claude Code names it: Edit's one replacement, MultiEdit's
 *  several, Write's whole new text. */
function editsOf(
  name: string | undefined,
  input: Json | undefined,
): { edits?: { path: string; before: string; after: string }[] } {
  const path = string(input, 'file_path');
  if (!input || !path) return {};
  if (name === 'Edit') {
    const before = string(input, 'old_string'),
      after = string(input, 'new_string');
    return before !== undefined && after !== undefined ? { edits: [{ path, before, after }] } : {};
  }
  if (name === 'MultiEdit') {
    const edits = objects(input, 'edits').flatMap((each) => {
      const before = string(each, 'old_string'),
        after = string(each, 'new_string');
      return before !== undefined && after !== undefined ? [{ path, before, after }] : [];
    });
    return edits.length ? { edits } : {};
  }
  if (name === 'Write') {
    const after = string(input, 'content');
    return after !== undefined ? { edits: [{ path, before: '', after }] } : {};
  }
  return {};
}
/** How full the model's context is, in tokens, and, once asked (`askContext`), what fills it. */
/** One of the session's MCP servers and how it is: `connected`, `failed`, `needs-auth`, `pending` or `disabled`. */
export type McpServer = {
  name: string;
  status: string;
  tools?: number;
  version?: string;
  error?: string;
  /** How it is reached (`stdio`, `http`, `sse`, `sdk` …) and where it is set (`user`, `project`, `plugin` …). */
  type?: string;
  scope?: string;
};

export type ContextUsage = {
  used: number;
  size: number;
  /** Its parts as its runtime names them: its instructions, tools, notes, messages, and the room left (`free`) and kept
   *  back for compacting (`buffer`). */
  parts?: { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' }[];
  /** The notes it read in (CLAUDE.md and the like). */
  files?: { path: string; tokens: number }[];
  skills?: { name: string; tokens: number }[];
  /** Each MCP server's tools. */
  servers?: { name: string; tokens: number }[];
};
/** A permission mode. */
export type Mode = { id: string; name: string; description?: string };
/** One of a coding agent's models or efforts: its id, and its name (the id when it gives none). */
export type Choice = { id: string; name: string; description?: string };
export type PlanEntry = { text: string; status: string };

function usageOf(json: Json | undefined): TurnUsage | undefined {
  const input = number(json, 'inputTokens'),
    output = number(json, 'outputTokens');
  if (input === undefined || output === undefined) return undefined;
  const optional = (key: 'cacheReadTokens' | 'cacheWriteTokens' | 'costUsd' | 'durationMs') => {
    const value = number(json, key);
    return value === undefined ? {} : { [key]: value };
  };
  const model = string(json, 'model');
  return {
    inputTokens: input,
    outputTokens: output,
    ...optional('cacheReadTokens'),
    ...optional('cacheWriteTokens'),
    ...optional('costUsd'),
    ...optional('durationMs'),
    ...(model ? { model } : {}),
  };
}

/** The features this class reads, named in its hello. */
const features: ConversationFeature[] = ['subagent', 'starting'];
const OPEN = 1;

const optionKinds = new Set<string>(['allow_once', 'allow_always', 'reject_once', 'reject_always', 'other']);

function parseApproval(json: unknown): Approval | null {
  const id = string(json, 'id');
  if (!id) return null;
  const approval: Approval = {
    id,
    title: string(json, 'title') ?? '',
    options: objects(json, 'options').flatMap((option) => {
      const oid = string(option, 'id');
      const kind = string(option, 'kind') ?? 'other';
      return oid
        ? [
            {
              id: oid,
              label: string(option, 'label') ?? oid,
              kind: (optionKinds.has(kind) ? kind : 'other') as Option['kind'],
            },
          ]
        : [];
    }),
  };
  const detail = string(json, 'detail'),
    match = string(json, 'match');
  if (detail) approval.detail = detail;
  if (match) approval.match = match;
  const questions = objects(json, 'questions').flatMap(parseQuestion);
  if (questions.length) approval.questions = questions as [Question, ...Question[]];
  return approval;
}

/** A question, or none when it lacks its id or its words; a choice without a label is left out on its own. */
function parseQuestion(json: Json): Question[] {
  const id = string(json, 'id'),
    text = string(json, 'text');
  if (!id || !text) return [];
  const choices = objects(json, 'choices').flatMap((choice) => {
    const label = string(choice, 'label'),
      description = string(choice, 'description');
    return label ? [{ label, ...(description ? { description } : {}) }] : [];
  });
  const header = string(json, 'header');
  return [
    {
      id,
      text,
      choices,
      multiple: json.multiple === true,
      typed: json.typed === true || !choices.length,
      ...(header ? { header } : {}),
      ...(json.secret === true ? { secret: true as const } : {}),
    },
  ];
}

/** An answered entry's `answers`: each question's that is a list of words, or none. */
function parseAnswers(json: unknown): Answers | undefined {
  const given = record(json);
  if (!given) return undefined;
  const answers = Object.fromEntries(
    Object.entries(given).flatMap(([id, words]) => {
      const kept = Array.isArray(words)
        ? words.filter((each): each is string => typeof each === 'string' && each !== '')
        : [];
      return kept.length ? [[id, kept]] : [];
    }),
  );
  return Object.keys(answers).length ? answers : undefined;
}

const choicesOf = (json: unknown): Choice[] =>
  objects({ list: json }, 'list').flatMap((row) => {
    const id = string(row, 'id');
    if (!id) return [];
    const description = string(row, 'description');
    return [{ id, name: string(row, 'name') || id, ...(description ? { description } : {}) }];
  });

const commandsOf = (json: unknown): Command[] =>
  objects({ list: json }, 'list').flatMap((row) => {
    const name = string(row, 'name');
    if (!name) return [];
    const hint = string(row, 'hint'),
      aliases = strings(row, 'aliases');
    return [
      {
        name,
        description: string(row, 'description') ?? '',
        ...(hint ? { hint } : {}),
        ...(typeof row.builtin === 'boolean' ? { builtin: row.builtin } : {}),
        ...(aliases.length ? { aliases } : {}),
      },
    ];
  });

const panelNames = new Set<string>([
  'usage',
  'status',
  'memory',
  'hooks',
  'skills',
  'permissions',
  'plugins',
  'sandbox',
  'output-styles',
]);
const tones = new Set<string>(['good', 'warn', 'bad']);
const sectionsOf = (json: unknown): PanelSection[] =>
  objects({ list: json }, 'list').map((section) => {
    const title = string(section, 'title');
    return {
      ...(title ? { title } : {}),
      rows: objects(section, 'rows').flatMap((row): PanelRow[] => {
        const label = string(row, 'label');
        if (!label) return [];
        const value = string(row, 'value'),
          note = string(row, 'note'),
          meter = number(row, 'meter'),
          tone = string(row, 'tone');
        return [
          {
            label,
            ...(value ? { value } : {}),
            ...(note ? { note } : {}),
            ...(meter !== undefined ? { meter: Math.min(1, Math.max(0, meter)) } : {}),
            ...(tone && tones.has(tone) ? { tone: tone as NonNullable<PanelRow['tone']> } : {}),
          },
        ];
      }),
    };
  });
const taskStates = new Set<string>(['running', 'done', 'failed', 'stopped']);
const tasksOf = (json: unknown): BackgroundTask[] =>
  objects({ list: json }, 'list').flatMap((row): BackgroundTask[] => {
    const id = string(row, 'id'),
      status = string(row, 'status');
    if (!id || !status || !taskStates.has(status)) return [];
    const startedAt = string(row, 'startedAt'),
      endedAt = string(row, 'endedAt'),
      output = string(row, 'output');
    return [
      {
        id,
        kind: string(row, 'kind') ?? 'task',
        title: string(row, 'title') ?? '',
        status: status as BackgroundTask['status'],
        ...(startedAt ? { startedAt } : {}),
        ...(endedAt ? { endedAt } : {}),
        ...(output ? { output } : {}),
      },
    ];
  });

function parseSubagent(json: Json): Subagent | null {
  const id = string(json, 'id');
  if (!id) return null;
  const subagent: Subagent = {
    id,
    task: string(json, 'task') ?? '',
    state: string(json, 'state') ?? 'running',
    startedAt: string(json, 'startedAt') ?? '',
  };
  for (const key of ['tool', 'parent', 'type', 'endedAt', 'step', 'result'] as const) {
    const value = string(json, key);
    if (value) subagent[key] = value;
  }
  return subagent;
}

/** A message the person sent, with the id it went with. */
type Sent = { text: string; id?: string };
/** How long a take-back and a rewind wait for their answer before they count as not done. */
const takeBackWait = 15_000;
const rewindWait = 60_000;
const panelWait = 20_000;
const mcpActWait = 30_000;
const asideWait = 90_000;

/**
 * Which of `list`, in order, are whole parts of `text`, the host's one message for several: a part starts where the text
 * does or after a blank line and ends where it does or before one, and each is looked for after the one before it.
 */
function partsOf(text: string, list: readonly string[]): number[] {
  const found: number[] = [];
  let from = 0;
  list.forEach((message, index) => {
    for (let at = text.indexOf(message, from); at >= 0; at = text.indexOf(message, at + 1)) {
      const end = at + message.length;
      if ((at === 0 || text.slice(0, at).endsWith('\n\n')) && (end === text.length || text.startsWith('\n\n', end))) {
        found.push(index);
        from = end;
        return;
      }
    }
  });
  return found;
}

export class Conversation {
  /** The log, as items: one for each entry, a tool call's updates applied to it, a subagent's latest said in place. */
  items: Item[] = [];
  /** The reply and the reasoning streaming now, not yet logged. */
  streaming = '';
  thinking = '';
  /** A turn is running and nothing in it waits for the person: something is being done. */
  working = false;
  /** What the running turn does now: its last tool call's title. */
  step?: string | undefined;
  /** When the running turn began, as its own event says, so a wait for the person counts in it. Unset where its
   *  start was not read. */
  turnStarted?: number | undefined;
  /** The approval that waits for the person, as the host's state says it. */
  approval: Approval | null = null;
  /** The code of what the engine last refused (`refusedCodes`), until something goes through. */
  refusal?: string | undefined;
  /** The code of why what was last sent (a message, an answer, a mode, a model) didn't go through: it stays until
   *  something is sent again or the agent takes it. */
  failure?: string | undefined;
  /** Why the agent can't be reached (`agent_unavailable`'s reason, or `agent_not_found`): the conversation has stopped,
   *  and `start` tries again. */
  unavailable?: string | undefined;
  /** The agent is starting again in place, and why (`update`, `sign-in`): what is sent meanwhile waits for it. */
  starting?: string | undefined;
  /** The connection is open and takes prompts. */
  connected = false;
  /** Its state has arrived. */
  loaded = false;
  /** The agent, as its state names it. */
  agent?: { id: string; name: string } | undefined;
  /** What the agent is working on, in a name and a line. */
  task: { name: string; summary: string } | null = null;
  /** The agent's plan, as it last said it. */
  plan: PlanEntry[] = [];
  /** How many messages wait for the conversation to be idle, to go as turns of their own (`state.held`). */
  held = 0;
  /** The messages handed to the running turn that it hasn't read yet, oldest first (`state.queued`): each can be taken
   *  back (`takeBack`) or sent now (`sendNow`). A message of this one's that is here isn't in `outgoing`. */
  queue: { id: string; text: string }[] = [];
  /** Its host lists the messages a running turn hasn't read, and takes them back or sends them now (`accepts` lists
   *  `queue`). */
  queues = false;
  /** Its host takes the conversation back to before one of the person's messages (`accepts` lists `rewind`). */
  rewinds = false;
  /** Opened at the log's latest events, this many of them (`pageSize`): the rest is read as asked (`readEarlier`).
   *  Left out, the whole log comes as it opens. */
  pageSize: number | undefined;
  /** The log has events before the first one held: `readEarlier` reads them. */
  earlier = false;
  /** An earlier page is being read. */
  readingEarlier = false;
  /** The number of the first event held, 0 while none are; 1 once the log is held from its start. */
  private first = 0;
  /** Changes to items before the first event held, kept until their page is read (`unplaced`). */
  private orphans: Json[] = [];
  /** How full the model's context is, in tokens, and what fills it once asked. */
  usage?: ContextUsage | undefined;
  /** Its host says what fills the context when asked (`accepts` lists `context`). */
  tellsContext = false;
  /** Its session's MCP servers and how each is, once asked (`askMcp`); `listsMcp` where its host can say. */
  mcp?: McpServer[] | undefined;
  listsMcp = false;
  /** Its host reconnects, enables and disables its MCP servers (`mcpAct`; `accepts` lists `mcp.act`). */
  actsOnMcp = false;
  /** Its host shows the runtime's own dialogs as panels (`askPanel`; `accepts` lists `panel`). */
  panels = false;
  /** Its host answers side questions apart from the conversation (`askAside`; `accepts` lists `aside`). */
  asides = false;
  /** Its host lists what runs in the background of the session, and stops it (`accepts` lists `tasks`). */
  listsTasks = false;
  /** What runs in the background of the session, and what ran there, the newest first, as its host last said it:
   *  said again whenever a task starts, ends or is stopped. Undefined until its host first says it. */
  tasks: BackgroundTask[] | undefined;
  /** Its host takes a message's id (`accepts` lists `prompt.id`). */
  takesIds = false;
  /** Its host takes a message for the turn that is running (`accepts` lists `steer`), read at the turn's next step. */
  steers = false;
  /** Its host takes an answer to each of an approval's questions at once (`accepts` lists `answer.answers`). */
  answersQuestions = false;
  /** Its host takes a model or an effort (`accepts` lists `model`). */
  choosesModel = false;
  /** The conversation's permission mode and the runtime's modes. A mode chosen here shows at once and goes back to the
   *  host's if it is refused. */
  mode?: string | undefined;
  modes: Mode[] = [];
  /** The coding agent's own `/` commands. */
  commands: Command[] = [];
  /** The models its runtime offers, the one chosen (the runtime's current one where none was), its effort and the
   *  efforts its model offers. */
  models: Choice[] = [];
  model?: string | undefined;
  effort?: string | undefined;
  efforts: Choice[] = [];
  /** Whether it answers in fast mode; null where its runtime has none. */
  fast: boolean | null = null;

  private asked = false;
  private hostMode?: string | undefined;
  private listedModel?: string | undefined;
  private hostModel?: string | undefined;
  private hostEffort?: string | undefined;
  /** Written while a turn ran, where the message couldn't be handed to that turn: sent one at a time as each turn ends.
   *  Each keeps the id it was first sent with: sent again, one its host already took starts nothing. */
  private waiting: Sent[] = [];
  private last = 0;
  private socket: Socket | null = null;
  private stopped = true;
  private generation = 0;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pending: Sent[] = [];
  private unconfirmed: Sent[] = [];
  /** Of those, the ones handed to a running turn (`steer`), in the order sent. */
  private handed: Sent[] = [];
  /** Handed to a running turn on a connection that then dropped, and not in the log yet: each waits for its line, and
   *  one the log still lacks once the turn is over goes then (`settle`). */
  private unsure: Sent[] = [];
  /** The last event its host's state spoke of: the log has caught up once it holds that one. */
  private hostLast = 0;
  private sentAfter = Number.MAX_SAFE_INTEGER;
  private listeners = new Set<() => void>();
  private notifyQueued = false;
  /** Answers given while there was no connection, sent after the next hello. */
  private answering: Json[] = [];
  /** What rewinds dropped: the events after `after` and before `before` are no longer part of the conversation, and
   *  are left out wherever they are read (a later page, an earlier one, a replay). Shared with the conversations an
   *  earlier page is read through. */
  private gone: { after: number; before: number }[] = [];
  /** The number of the event the plan was last said in. */
  private planAt = 0;
  /** Take-backs and rewinds waiting for their answer. */
  private takingBack = new Map<string, (withdrawn: boolean) => void>();
  private rewinding: { event: number; done: (rewound: boolean) => void }[] = [];
  /** Panels, MCP actions and side questions waiting for their answer, oldest first. */
  private panelsAsked: { name: PanelName; done: (panel: Panel | null) => void }[] = [];
  private mcpActing: ((done: boolean) => void)[] = [];
  private asidesAsked: { id: string; done: (answer: string | null) => void }[] = [];

  private readonly client: EngineClient;
  readonly agentID: string;

  constructor(client: EngineClient, agentID: string) {
    this.client = client;
    this.agentID = agentID;
  }

  /** Messages written while a turn ran, waiting to be sent, oldest first. */
  get queued(): string[] {
    return this.waiting.map((message) => message.text);
  }

  /** What was sent that the log doesn't show yet, oldest first; those the running turn holds unread are in `queue`
   *  instead. */
  get outgoing(): string[] {
    const queued = new Set(this.queue.map((message) => message.id));
    return [...this.unsure, ...this.unconfirmed, ...this.pending]
      .filter((message) => message.id === undefined || !queued.has(message.id))
      .map((message) => message.text);
  }

  /** The number of the last event of the log this one has. */
  get lastEvent(): number {
    return this.last;
  }

  /** Each change. Returns the call that stops listening. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed() {
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    const notify = () => {
      this.notifyQueued = false;
      for (const listener of [...this.listeners]) listener();
    };
    // Catching up on its log, each event comes in a frame of its own: what listens is told once in a while, not each.
    if (this.last < this.hostLast) setTimeout(notify, 16);
    else queueMicrotask(notify);
  }

  /**
   * Reads the log through the read route, without opening the conversation: an ended or sleeping agent is never woken.
   * Every event after the last one held is read, page by page, and kept as items, as an open conversation keeps them;
   * `loaded` is then set. Says whether all of it was read.
   */
  async read(): Promise<boolean> {
    for (;;) {
      let page: Awaited<ReturnType<EngineClient['conversationEvents']>>;
      try {
        page = await this.client.conversationEvents(this.agentID, { since: this.last, limit: 500 });
      } catch {
        return false;
      }
      for (const event of page.events as unknown as Json[]) {
        const n = number(event, 'n');
        if (n === undefined || n <= this.last) continue;
        this.last = n;
        this.handle(n, event);
      }
      if (!page.more || !page.events.length) break;
    }
    this.loaded = true;
    this.changed();
    return true;
  }

  /** Opens the conversation, and keeps it open until `stop`. */
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.unavailable = undefined;
    const run = ++this.generation;
    // Paged and holding nothing yet: the latest page is read first, without waking the agent; the conversation then
    // opens from its last event, so only what comes after is sent. A page that can't be read opens it from the start.
    if (this.pageSize && this.last === 0)
      void this.readLatest(this.pageSize).then(() => {
        if (run === this.generation && !this.stopped) this.open(run);
      });
    else this.open(run);
  }

  /** The log's latest events, `limit` of them, kept as items. */
  private async readLatest(limit: number) {
    try {
      const page = await this.client.conversationEvents(this.agentID, { limit });
      const events = page.events as unknown as Json[];
      for (const event of events) {
        const n = number(event, 'n');
        if (n === undefined || n <= this.last) continue;
        if (!this.first) this.first = n;
        this.last = n;
        this.handle(n, event);
      }
      this.earlier = page.more;
      if (!events.length) this.first = 1;
      this.changed();
    } catch {
      // Opened from the start instead.
    }
  }

  /**
   * Reads the page of events before the first one held, `pageSize` of them (200 when not paged), and puts its items
   * before those held: what a person scrolling up asks for. Changes to its items that came later (a tool call's update,
   * an approval's answer) are applied to them. Nothing is woken.
   */
  async readEarlier(): Promise<void> {
    if (!this.earlier || this.readingEarlier || this.first <= 1) return;
    this.readingEarlier = true;
    this.changed();
    try {
      const page = await this.client.conversationEvents(this.agentID, {
        before: this.first,
        limit: this.pageSize ?? 200,
      });
      // Its events are read as a conversation of their own would read them, so nothing of what they say (a turn that
      // ran then, an approval that waited then) changes this one's state.
      const older = new Conversation(this.client, this.agentID);
      older.gone = this.gone;
      for (const event of page.events as unknown as Json[]) {
        const n = number(event, 'n');
        if (n === undefined || n >= this.first) continue;
        older.handle(n, event);
      }
      const newer = new Set(this.items.flatMap((item) => (item.kind === 'subagent' ? [item.subagent.id] : [])));
      // A subagent is one item, at its latest: one said again later is the one kept.
      this.items = [
        ...older.items.filter((item) => item.kind !== 'subagent' || !newer.has(item.subagent.id)),
        ...this.items,
      ];
      const firstRead = number(page.events[0] as unknown as Json, 'n');
      this.first = firstRead ?? 1;
      this.earlier = page.more && this.first > 1;
      const waiting = this.orphans;
      this.orphans = [];
      for (const event of waiting) if (!this.patch(event)) this.unplaced(event);
    } catch {
      // Asked again on the next scroll.
    } finally {
      this.readingEarlier = false;
      this.changed();
    }
  }

  stop() {
    this.stopped = true;
    this.generation += 1;
    clearTimeout(this.retry);
    this.socket?.close(1000);
    this.socket = null;
    this.connected = false;
    this.linkEnded();
    this.changed();
  }

  /** The connection ended with messages sent and not in the log: written again on the next one, each with its id where
   *  its host takes ids; one handed to a running turn without one waits (`unsure`). A take-back or a rewind still
   *  waiting for its answer is not done. */
  private linkEnded() {
    this.abandon();
    if (this.takesIds) {
      this.pending = [...this.unsure, ...this.unconfirmed, ...this.pending];
      this.unsure = [];
      this.unconfirmed = [];
      this.handed = [];
      return;
    }
    const plain = this.unconfirmed.filter((message) => !this.handed.includes(message));
    this.unsure = [...this.unsure, ...this.handed];
    this.pending = [...plain, ...this.pending];
    this.unconfirmed = [];
    this.handed = [];
  }

  /** What was handed over before a connection dropped, once the log has caught up on the new one: with the turn over
   *  and still no line for it, the host never had it, and it goes as a queued message does. */
  private settle() {
    if (!this.unsure.length || !this.connected || this.last < this.hostLast || this.working || this.approval) return;
    this.waiting = [...this.unsure, ...this.waiting];
    this.unsure = [];
    this.deliver(this.waiting.shift()!);
  }

  /** Sends a message: a turn of its own, handed to the running turn where its host takes that, or queued until the
   *  turn ends. Opens the conversation if it isn't. */
  send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    this.failure = undefined;
    // A turn is running and its host takes a message for it: handed over now, to be read at the turn's next step. Not
    // past an approval that waits, nor ahead of what is already queued, and never one of the agent's commands.
    if (
      this.working &&
      this.steers &&
      !this.approval &&
      !this.starting &&
      !this.waiting.length &&
      !this.unsure.length &&
      this.connected &&
      !text.startsWith('/')
    ) {
      this.sentAfter = Math.min(this.sentAfter, this.last);
      const message = this.identified({ text });
      this.unconfirmed.push(message);
      this.handed.push(message);
      this.write({ type: 'steer', text, ...(message.id ? { id: message.id } : {}) });
      this.changed();
      return;
    }
    if (this.working || this.approval || this.starting || this.waiting.length || this.unsure.length) {
      this.waiting.push({ text });
      this.changed();
      return;
    }
    this.deliver({ text });
  }

  /** Takes a queued message out: only if `text` is still the message at `index`. Says whether one was taken. */
  unqueue(index: number, text?: string): boolean {
    if (index < 0 || index >= this.waiting.length || (text !== undefined && this.waiting[index]!.text !== text))
      return false;
    this.waiting.splice(index, 1);
    this.changed();
    return true;
  }

  /**
   * Takes back a message of `queue` before the running turn reads it: true once its host says it was withdrawn (it is
   * then neither in `queue` nor in `outgoing`, and never logged); false when the turn already read it, on a lost
   * connection, or after 15 s.
   */
  takeBack(id: string): Promise<boolean> {
    if (!this.connected || this.socket?.readyState !== OPEN || !this.queues) return Promise.resolve(false);
    this.takingBack.get(id)?.(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(false), takeBackWait);
      const done = (withdrawn: boolean) => {
        clearTimeout(timer);
        if (this.takingBack.get(id) === done) this.takingBack.delete(id);
        resolve(withdrawn);
      };
      this.takingBack.set(id, done);
      this.write({ type: 'unqueue', id });
    });
  }

  /** The running turn makes way for a message of `queue`, which then runs; nothing is cancelled. */
  sendNow(id: string) {
    if (!this.queues || !this.queue.some((message) => message.id === id)) return;
    this.write({ type: 'send-now', id });
  }

  /**
   * Takes the conversation back to just before the person's message of the `user` item numbered `event`, its files too
   * with `files`: true once its host logs the `rewound` event for it (the items after that message are then gone);
   * false when refused, on a lost connection, or after 60 s.
   */
  rewind(event: number, files: boolean): Promise<boolean> {
    if (!this.connected || this.socket?.readyState !== OPEN || !this.rewinds) return Promise.resolve(false);
    this.failure = undefined;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(false), rewindWait);
      const waiting = {
        event,
        done: (rewound: boolean) => done(rewound),
      };
      const done = (rewound: boolean) => {
        clearTimeout(timer);
        this.rewinding = this.rewinding.filter((each) => each !== waiting);
        resolve(rewound);
      };
      this.rewinding.push(waiting);
      this.write({ type: 'rewind', event, files });
    });
  }

  /** Every take-back, rewind, panel, MCP action and side question still waiting is not done. */
  private abandon() {
    for (const done of [...this.takingBack.values()]) done(false);
    this.takingBack.clear();
    for (const waiting of [...this.rewinding]) waiting.done(false);
    for (const waiting of [...this.panelsAsked]) waiting.done(null);
    for (const done of [...this.mcpActing]) done(false);
    for (const waiting of [...this.asidesAsked]) waiting.done(null);
  }

  /** A request answered later: `done` once, with its answer, or with `none` after `wait` ms. */
  private awaiting<T>(
    wait: number,
    none: T,
    add: (done: (answer: T) => void) => void,
    remove: (done: (answer: T) => void) => void,
  ) {
    return new Promise<T>((resolve) => {
      const done = (answer: T) => {
        clearTimeout(timer);
        remove(done);
        resolve(answer);
      };
      const timer = setTimeout(() => done(none), wait);
      add(done);
    });
  }

  /**
   * What one of the runtime's dialogs shows (its usage, status, memory …), asked of a host that shows panels: the
   * panel, or null when refused, on a lost connection, or after 20 s.
   */
  askPanel(name: PanelName): Promise<Panel | null> {
    if (!this.connected || this.socket?.readyState !== OPEN || !this.panels) return Promise.resolve(null);
    const promise = this.awaiting<Panel | null>(
      panelWait,
      null,
      (done) => this.panelsAsked.push({ name, done }),
      (done) => {
        this.panelsAsked = this.panelsAsked.filter((each) => each.done !== done);
      },
    );
    this.write({ type: 'panel', name });
    return promise;
  }

  /**
   * Reconnects, enables or disables one of the session's MCP servers: true once the fresh list arrives (in `mcp`),
   * false when refused, on a lost connection, or after 30 s.
   */
  mcpAct(server: string, act: 'reconnect' | 'enable' | 'disable'): Promise<boolean> {
    if (!this.connected || this.socket?.readyState !== OPEN || !this.actsOnMcp) return Promise.resolve(false);
    const promise = this.awaiting<boolean>(
      mcpActWait,
      false,
      (done) => this.mcpActing.push(done),
      (done) => {
        this.mcpActing = this.mcpActing.filter((each) => each !== done);
      },
    );
    this.write({ type: 'mcp.act', server, act });
    return promise;
  }

  /**
   * A side question about the conversation, answered apart from it and never part of it, while a turn runs or with
   * none: the answer as Markdown, or null when refused, on a lost connection, or after 90 s.
   */
  askAside(text: string): Promise<string | null> {
    const question = text.trim();
    if (!question || !this.connected || this.socket?.readyState !== OPEN || !this.asides) return Promise.resolve(null);
    const id = crypto.randomUUID();
    const promise = this.awaiting<string | null>(
      asideWait,
      null,
      (done) => this.asidesAsked.push({ id, done }),
      (done) => {
        this.asidesAsked = this.asidesAsked.filter((each) => each.done !== done);
      },
    );
    this.write({ type: 'aside', id, text: question.slice(0, 10_000) });
    return promise;
  }

  /** Asks what runs in the background of the session: answered in `tasks`. Says whether it went. */
  askTasks(): boolean {
    if (this.socket?.readyState !== OPEN || !this.listsTasks) return false;
    this.write({ type: 'tasks' });
    return true;
  }

  /** Stops a background task by its id: `tasks` is said again once it has stopped. */
  stopTask(id: string) {
    if (!this.listsTasks) return;
    this.write({ type: 'task.stop', id });
  }

  /** Answers an approval with one of its options, by its id. */
  answer(approval: string, option: string) {
    this.give({ type: 'answer', approval, option });
  }

  /** Answers each of an approval's questions at once, on a host that takes that (`answersQuestions`). */
  answerQuestions(approval: string, answers: Answers) {
    this.give({ type: 'answer', approval, answers });
  }

  /** An answer, sent on an open connection; with none, it waits, one is opened at once, and it goes after the hello. */
  private give(answer: Json) {
    this.failure = undefined;
    if (this.connected && this.socket?.readyState === OPEN) this.write(answer);
    else {
      this.answering.push(answer);
      if (this.stopped) this.start();
      else if (!this.socket) {
        clearTimeout(this.retry);
        this.open(this.generation);
      }
    }
    this.changed();
  }

  /** Stops the running turn; what waits for it on the host is dropped. */
  cancel() {
    this.write({ type: 'cancel' });
  }

  /** Changes the conversation's permission mode to one of its modes, on an open connection: says whether it went. */
  setMode(id: string): boolean {
    if (this.socket?.readyState !== OPEN || !this.modes.some((mode) => mode.id === id) || id === this.mode)
      return false;
    this.failure = undefined;
    this.mode = id;
    this.write({ type: 'mode', mode: id });
    this.changed();
    return true;
  }

  /** Changes the model or the effort the conversation uses, from its next turn, to one its host listed, on an open
   *  connection to a host that takes it: says whether it went. */
  choose(field: 'model' | 'effort', id: string): boolean {
    const listed = field === 'model' ? this.models : this.efforts,
      now = field === 'model' ? this.model : this.effort;
    if (this.socket?.readyState !== OPEN || !this.choosesModel || !listed.some((each) => each.id === id) || id === now)
      return false;
    this.failure = undefined;
    if (field === 'model') this.model = id;
    else this.effort = id;
    this.write({ type: 'model', [field]: id });
    this.changed();
    return true;
  }

  /** Turns fast mode on or off, from its next turn, on an open connection to a host that has it: says whether it went. */
  /** Asks for the session's MCP servers: answered in `mcp`, where the host can say them. */
  askMcp(): boolean {
    if (this.socket?.readyState !== OPEN || !this.listsMcp) return false;
    this.write({ type: 'mcp' });
    return true;
  }

  /** Asks what fills the context: answered in `usage`, where the host can say it. */
  askContext(): boolean {
    if (this.socket?.readyState !== OPEN || !this.tellsContext) return false;
    this.write({ type: 'context' });
    return true;
  }

  setFast(on: boolean): boolean {
    if (this.socket?.readyState !== OPEN || !this.choosesModel || this.fast === null || this.fast === on) return false;
    this.failure = undefined;
    this.fast = on;
    this.write({ type: 'model', fast: on });
    this.changed();
    return true;
  }

  /** The approval that waits: the state's, or the last unanswered one in the log. */
  get openApproval(): Approval | null {
    if (this.approval) return this.approval;
    for (let index = this.items.length - 1; index >= 0; index--) {
      const item = this.items[index]!;
      if (item.kind === 'approval' && !item.answered) return item.approval;
    }
    return null;
  }

  private deliver(message: Sent) {
    this.sentAfter = Math.min(this.sentAfter, this.last);
    if (this.connected) this.prompt(message);
    else {
      this.pending.push(message);
      this.start();
    }
    this.changed();
  }

  private identified(message: Sent): Sent {
    if (this.takesIds && !message.id) message.id = crypto.randomUUID();
    return message;
  }

  private prompt(message: Sent) {
    this.identified(message);
    this.unconfirmed.push(message);
    this.write({ type: 'prompt', text: message.text, ...(message.id ? { id: message.id } : {}) });
  }

  private write(message: Json) {
    if (this.socket?.readyState !== OPEN) return;
    // A refusal that follows one of these is about it, not about looking.
    if (message.type === 'prompt' || message.type === 'steer' || message.type === 'answer' || message.type === 'rewind')
      this.asked = true;
    this.socket.send(JSON.stringify(message));
  }

  private open(run: number) {
    if (this.stopped || run !== this.generation) return;
    let socket: Socket;
    try {
      socket = this.client.socket(`/v1/agents/${encodeURIComponent(this.agentID)}/conversation`);
    } catch {
      this.retry = setTimeout(() => this.open(run), 2000);
      return;
    }
    this.socket = socket;
    let spoke = false;
    socket.onopen = () => {
      if (run !== this.generation) {
        socket.close(1000);
        return;
      }
      socket.send(JSON.stringify({ type: 'hello', protocol: protocolVersion, since: this.last, features }));
      this.connected = true;
      this.refusal = undefined;
      this.asked = false;
      const answers = this.answering;
      this.answering = [];
      for (const answer of answers) this.write(answer);
      const queued = this.pending;
      this.pending = [];
      for (const message of queued) this.prompt(message);
      this.changed();
    };
    socket.onerror = () => {};
    socket.onmessage = (event) => {
      if (run !== this.generation || typeof event.data !== 'string') return;
      for (const line of event.data.split('\n')) {
        if (!line.trim()) continue;
        let json: Json | undefined;
        try {
          json = record(JSON.parse(line));
        } catch {
          continue;
        }
        if (!json) continue;
        if (json.type === 'refused') this.refused(string(json, 'code') ?? '', string(json, 'reason'), socket);
        else {
          if (!spoke) {
            spoke = true;
            this.refusal = undefined;
            this.attempt = 0;
          }
          this.apply(json);
        }
      }
    };
    socket.onclose = (event) => {
      if (run !== this.generation) return;
      this.socket = null;
      this.connected = false;
      this.linkEnded();
      if (event.code === 4404) {
        this.stopped = true;
        this.unavailable = 'agent_not_found';
      }
      this.changed();
      if (this.stopped) return;
      // The engine restarting closes with 1012: at once, the first time. Otherwise each try waits longer, up to half a
      // minute, until the engine speaks again. Before each, where the engine is is read again (`relocate`).
      const wait =
        this.attempt === 0 ? (event.code === 1012 ? 0 : 300) : Math.min(30, 2 ** Math.min(this.attempt, 5)) * 1000;
      this.attempt += 1;
      this.retry = setTimeout(() => void this.client.relocate().then(() => this.open(run)), wait);
    };
  }

  private refused(code: string, reason: string | undefined, socket: Socket) {
    // The answer to a panel, an MCP action, a side question or a task stop: the oldest waiting is not done, and nothing
    // else about the conversation changes.
    if (
      code === 'panel_unavailable' ||
      code === 'mcp_failed' ||
      code === 'aside_unavailable' ||
      code === 'task_failed'
    ) {
      if (code === 'panel_unavailable') this.panelsAsked[0]?.done(null);
      else if (code === 'mcp_failed') this.mcpActing[0]?.(false);
      else if (code === 'aside_unavailable') this.asidesAsked[0]?.done(null);
      this.refusal = code;
      this.changed();
      return;
    }
    // A mode or model the host doesn't take: the choice goes back to the host's, and `failure` says why. The
    // connection stays.
    if (code === 'mode_invalid') {
      this.mode = this.hostMode;
      this.failure = code;
      this.changed();
      return;
    }
    if (code === 'model_invalid') {
      this.model = this.hostModel ?? this.listedModel;
      this.effort = this.hostEffort;
      this.failure = code;
      this.changed();
      return;
    }
    this.refusal = code;
    // A rewind waiting for its answer was refused: the oldest one, as the host answers them in order.
    if (
      this.rewinding.length &&
      (code === 'rewind_unavailable' ||
        code === 'invalid_message' ||
        code === 'forbidden' ||
        code === 'agent_unavailable' ||
        (code === 'turn_running' && !this.handed.length && !this.unconfirmed.length))
    )
      this.rewinding[0]!.done(false);
    if (code === 'turn_running' && (this.handed.length || this.unconfirmed.length)) {
      // What was on its way waits for the turn that is running, and nothing failed. One handed to that turn came back
      // (an approval got there first): only that one, the newest. Else another turn began before a message arrived.
      const back = this.handed.pop();
      if (back !== undefined) {
        const index = this.unconfirmed.lastIndexOf(back);
        if (index >= 0) this.unconfirmed.splice(index, 1);
        this.waiting.unshift(back);
      } else {
        this.waiting = [...this.unconfirmed, ...this.waiting];
        this.unconfirmed = [];
      }
      this.refusal = undefined;
      this.asked = false;
      if (!this.working && !this.approval && this.waiting.length) this.deliver(this.waiting.shift()!);
      this.changed();
      return;
    }
    if (code === 'turn_running') {
      this.refusal = undefined;
      this.asked = false;
      this.changed();
      return;
    }
    if (this.asked) {
      this.failure = code;
      this.asked = false;
    }
    if (code === 'agent_unavailable') {
      // An agent that can't be reached has nothing to connect to: the engine closes the connection, and `start` tries
      // again (once the agent runs).
      this.unavailable = reason ?? code;
      this.linkEnded();
      this.stopped = true;
      socket.close(1000);
    }
    this.changed();
  }

  private apply(json: Json) {
    switch (json.type) {
      case 'state': {
        const state = object(json, 'state');
        if (!state) return;
        this.loaded = true;
        this.starting = undefined;
        const agent = object(state, 'agent'),
          id = string(agent, 'id');
        if (id) this.agent = { id, name: string(agent, 'name') ?? '' };
        const running = string(state, 'turn') === 'running';
        this.approval = parseApproval(state.approval);
        // The turn's start as its host says it, which holds however little of the log is read here. A host that
        // doesn't say it leaves the start to the turn's own event.
        const began = Date.parse(string(state, 'turnStartedAt') ?? '');
        if (!running) this.turnStarted = undefined;
        else if (!Number.isNaN(began)) this.turnStarted = began;
        this.setWorking(running && !this.approval);
        const accepts = strings(state, 'accepts');
        this.steers = accepts.includes('steer');
        this.takesIds = accepts.includes('prompt.id');
        this.choosesModel = accepts.includes('model');
        this.tellsContext = accepts.includes('context');
        this.listsMcp = accepts.includes('mcp');
        this.actsOnMcp = accepts.includes('mcp.act');
        this.panels = accepts.includes('panel');
        this.asides = accepts.includes('aside');
        this.listsTasks = accepts.includes('tasks');
        this.answersQuestions = accepts.includes('answer.answers');
        this.queues = accepts.includes('queue');
        this.rewinds = accepts.includes('rewind');
        this.queue = objects(state, 'queued').flatMap((row) => {
          const id = string(row, 'id');
          return id ? [{ id, text: string(row, 'text') ?? '' }] : [];
        });
        this.commands = commandsOf(state.commands);
        this.held = number(state, 'held') ?? 0;
        const reported = number(state, 'last');
        if (reported !== undefined && reported < this.last) this.last = reported;
        if (reported !== undefined) this.hostLast = reported;
        this.settle();
        if (
          this.connected &&
          this.last >= this.hostLast &&
          !this.working &&
          !this.approval &&
          this.waiting.length &&
          !this.unconfirmed.length &&
          !this.pending.length
        ) {
          this.deliver(this.waiting.shift()!);
        }
        break;
      }
      case 'event': {
        const event = object(json, 'event'),
          n = number(event, 'n');
        if (!event || n === undefined) return;
        this.last = Math.max(this.last, n);
        this.handle(n, event);
        this.settle();
        break;
      }
      case 'delta': {
        const text = string(json, 'text') ?? '';
        if (json.kind === 'message') this.streaming += text;
        else if (json.kind === 'thought') this.thinking += text;
        else return;
        break;
      }
      case 'progress':
        // What has streamed of the turn so far, which the deltas that follow continue.
        this.streaming = string(json, 'message') ?? '';
        this.thinking = string(json, 'thought') ?? '';
        break;
      case 'models': {
        this.models = choicesOf(json.models);
        const current = string(json, 'current');
        this.listedModel = current;
        if (this.hostModel === undefined && current) this.model = current;
        break;
      }
      case 'model': {
        // null: the coding agent's own default, which the models' list says as its current one.
        this.hostModel = string(json, 'model');
        this.hostEffort = string(json, 'effort');
        this.model = this.hostModel ?? this.listedModel;
        this.effort = this.hostEffort;
        this.efforts = choicesOf(json.efforts);
        this.fast = typeof json.fast === 'boolean' ? json.fast : null;
        break;
      }
      case 'mode': {
        const mode = string(json, 'mode');
        if (mode) {
          this.mode = mode;
          this.hostMode = mode;
        }
        const modes = choicesOf(json.modes);
        if (modes.length) this.modes = modes;
        break;
      }
      case 'mcp': {
        this.mcp = objects(json, 'servers').flatMap((row) => {
          const name = string(row, 'name');
          if (!name) return [];
          const tools = number(row, 'tools'),
            version = string(row, 'version'),
            error = string(row, 'error'),
            type = string(row, 'type'),
            scope = string(row, 'scope');
          return [
            {
              name,
              status: string(row, 'status') ?? 'pending',
              ...(tools !== undefined ? { tools } : {}),
              ...(version ? { version } : {}),
              ...(error ? { error } : {}),
              ...(type ? { type } : {}),
              ...(scope ? { scope } : {}),
            },
          ];
        });
        // The fresh list an MCP action waits for.
        this.mcpActing[0]?.(true);
        break;
      }
      case 'panel': {
        const name = string(json, 'name');
        const waiting = this.panelsAsked.find((each) => each.name === name);
        if (waiting && name && panelNames.has(name))
          waiting.done({ name: name as PanelName, sections: sectionsOf(json.sections) });
        return;
      }
      case 'aside': {
        const id = string(json, 'id');
        this.asidesAsked.find((each) => each.id === id)?.done(string(json, 'text') ?? '');
        return;
      }
      case 'tasks':
        this.tasks = tasksOf(json.tasks);
        break;
      case 'usage': {
        const context = object(json, 'context'),
          used = number(context, 'used'),
          size = number(context, 'size');
        if (used === undefined || !size) break;
        const named = (rows: Json[], key: string) =>
          rows.flatMap((row) => {
            const name = string(row, key),
              tokens = number(row, 'tokens');
            return name && tokens !== undefined ? [{ name, tokens }] : [];
          });
        const parts: NonNullable<ContextUsage['parts']> = [];
        for (const row of objects(context, 'parts')) {
          const name = string(row, 'name'),
            tokens = number(row, 'tokens'),
            kind = string(row, 'kind');
          if (name && tokens !== undefined && (kind === 'used' || kind === 'free' || kind === 'buffer'))
            parts.push({ name, tokens, kind });
        }
        // A plain count (after each turn) keeps what was last said fills it: that is said only when asked.
        const told: ContextUsage = parts.length
          ? {
              used,
              size,
              parts,
              files: named(objects(context, 'files'), 'path').map((row) => ({ path: row.name, tokens: row.tokens })),
              skills: named(objects(context, 'skills'), 'name'),
              servers: named(objects(context, 'servers'), 'name'),
            }
          : { ...this.usage, used, size };
        this.usage = told;
        break;
      }
      case 'task': {
        const task = object(json, 'task'),
          name = string(task, 'name');
        this.task = name === undefined ? null : { name, summary: string(task, 'summary') ?? '' };
        break;
      }
      case 'starting':
        this.starting = string(json, 'why') ?? 'restart';
        break;
      case 'unqueued': {
        const id = string(json, 'id');
        if (!id) return;
        if (json.withdrawn === true) {
          // Taken back: it is gone, never to be logged, and nothing of it is drawn as on its way.
          const other = (message: Sent) => message.id !== id;
          this.unsure = this.unsure.filter(other);
          this.unconfirmed = this.unconfirmed.filter(other);
          this.pending = this.pending.filter(other);
          this.handed = this.handed.filter(other);
          this.queue = this.queue.filter((message) => message.id !== id);
        }
        this.takingBack.get(id)?.(json.withdrawn === true);
        break;
      }
      default:
        return;
    }
    this.changed();
  }

  private clearStream() {
    this.streaming = '';
    this.thinking = '';
  }

  private setWorking(on: boolean) {
    const ended = this.working && !on;
    if (!on) this.step = undefined;
    this.working = on;
    // The turn is over: the next queued message goes.
    if (ended && !this.approval && !this.starting && this.waiting.length) this.deliver(this.waiting.shift()!);
  }

  /** Applies a change to an item logged before it (a tool call's update, an approval's answer): whether its item is
   *  held. */
  private patch(event: Json): boolean {
    const id = string(event, 'id') ?? '';
    if (event.kind === 'tool.update') {
      for (let index = this.items.length - 1; index >= 0; index--) {
        const item = this.items[index]!;
        if (item.kind !== 'step' || item.step !== id) continue;
        const detail = string(event, 'detail'),
          paths = strings(event, 'paths'),
          exitCode = number(event, 'exitCode'),
          durationMs = number(event, 'durationMs'),
          published = strings(event, 'published');
        this.items[index] = {
          ...item,
          title: string(event, 'title') ?? item.title,
          summary: string(event, 'summary') ?? item.summary,
          status: string(event, 'status') ?? item.status,
          ...(detail ? { detail } : {}),
          ...(paths.length ? { paths } : {}),
          ...(exitCode !== undefined ? { exitCode } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
          ...(published.length ? { published } : {}),
        };
        return true;
      }
      return false;
    }
    if (event.kind === 'answered') {
      const option = string(event, 'option') ?? '',
        by = string(event, 'by'),
        answers = parseAnswers(event.answers);
      let found = false;
      this.items = this.items.map((item) => {
        if (item.kind !== 'approval' || item.approval.id !== id) return item;
        found = true;
        return { ...item, answered: { option, ...(by ? { by } : {}), ...(answers ? { answers } : {}) } };
      });
      return found;
    }
    return false;
  }

  /** A change to an item before the first event held: kept, and applied once the page with its item is read. */
  private unplaced(event: Json) {
    if (this.first > 1) this.orphans.push(event);
  }

  private upsert(item: Item) {
    const index = this.items.findIndex((each) => each.id === item.id);
    if (index >= 0) this.items[index] = item;
    else this.items.push(item);
  }

  /** The person's own line confirms what was sent: by its ids where its host takes them, else by its words. */
  private confirm(n: number, mine: string, ids: string[]) {
    const isIt = (message: Sent) => message.id !== undefined && ids.includes(message.id);
    if (ids.length && [...this.unsure, ...this.unconfirmed, ...this.pending, ...this.waiting].some(isIt)) {
      this.unsure = this.unsure.filter((message) => !isIt(message));
      this.unconfirmed = this.unconfirmed.filter((message) => !isIt(message));
      this.pending = this.pending.filter((message) => !isIt(message));
      this.waiting = this.waiting.filter((message) => !isIt(message));
    } else if (this.unsure.length || this.unconfirmed.length) {
      // Its words whole: one handed over before a connection dropped first, then one sent on this one; else several the
      // host sent on as one message, each of ours that is one of its parts; else the oldest sent since the log's end then.
      const known = this.unsure.findIndex((message) => message.text === mine);
      const index = known >= 0 ? -1 : this.unconfirmed.findIndex((message) => message.text === mine);
      if (known >= 0) this.unsure.splice(known, 1);
      else if (index >= 0) this.unconfirmed.splice(index, 1);
      else {
        const doubted = this.unsure.length,
          found = partsOf(
            mine,
            [...this.unsure, ...this.unconfirmed].map((message) => message.text),
          );
        if (found.length) {
          this.unsure = this.unsure.filter((_, at) => !found.includes(at));
          this.unconfirmed = this.unconfirmed.filter((_, at) => !found.includes(at + doubted));
        } else if (this.unconfirmed.length && n > this.sentAfter) this.unconfirmed.shift();
      }
    }
    this.handed = this.handed.filter((message) => this.unconfirmed.includes(message));
    if (!this.unconfirmed.length && !this.pending.length) this.sentAfter = Number.MAX_SAFE_INTEGER;
  }

  /** What a `rewound` event numbered `n` says: the items of the events it drops go, and those events are skipped
   *  wherever they are read from now on. */
  private rewound(n: number, event: Json) {
    const after = number(event, 'after');
    if (after === undefined || after >= n) return;
    if (!this.gone.some((range) => range.after === after && range.before === n)) this.gone.push({ after, before: n });
    this.items = this.items.filter((item) => item.id <= after || item.id >= n);
    this.orphans = this.orphans.filter((orphan) => {
      const at = number(orphan, 'n');
      return at === undefined || at <= after || at >= n;
    });
    if (this.planAt > after && this.planAt < n) {
      this.plan = [];
      this.planAt = 0;
    }
    this.clearStream();
    const files = string(event, 'files'),
      changed = number(event, 'changed');
    this.upsert({
      id: n,
      kind: 'rewound',
      files: files === 'restored' || files === 'unavailable' ? files : 'kept',
      ...(changed !== undefined ? { changed } : {}),
    });
    for (const waiting of this.rewinding.filter((each) => each.event - 1 === after)) waiting.done(true);
  }

  private handle(n: number, event: Json) {
    // An event a rewind dropped is no longer part of the conversation.
    if (this.gone.some((range) => n > range.after && n < range.before)) return;
    switch (event.kind) {
      case 'user': {
        this.failure = undefined;
        this.asked = false;
        const text = string(event, 'text') ?? '',
          ids = strings(event, 'ids'),
          from = object(event, 'from'),
          mark = string(event, 'mark');
        this.confirm(n, text, ids);
        // Read by the turn: it leaves the queue now, not when the next state says so, so it is never drawn twice.
        if (ids.length) this.queue = this.queue.filter((message) => !ids.includes(message.id));
        const agent = string(from, 'agent');
        this.upsert({
          id: n,
          kind: 'user',
          text,
          ...(ids.length ? { ids } : {}),
          ...(agent ? { from: { agent, name: string(from, 'name') ?? '', handle: string(from, 'handle') ?? '' } } : {}),
          ...(mark ? { mark } : {}),
        });
        break;
      }
      case 'message': {
        this.clearStream();
        const text = string(event, 'text') ?? '',
          mark = string(event, 'mark');
        if (text) this.upsert({ id: n, kind: 'message', text, ...(mark ? { mark } : {}) });
        break;
      }
      case 'thought': {
        this.clearStream();
        const text = string(event, 'text') ?? '';
        if (text) this.upsert({ id: n, kind: 'thought', text });
        break;
      }
      case 'command': {
        this.clearStream();
        const name = string(event, 'name') ?? '',
          text = string(event, 'text') ?? '';
        if (text) this.upsert({ id: n, kind: 'command', name, text });
        break;
      }
      case 'rewound':
        this.rewound(n, event);
        break;
      case 'tool': {
        const title = string(event, 'title') ?? '',
          summary = string(event, 'summary') ?? title,
          detail = string(event, 'detail'),
          command = string(event, 'command'),
          paths = strings(event, 'paths');
        const input = object(event, 'input');
        const toolName = string(event, 'name');
        const code = (string(event, 'name') ?? '').endsWith('__show_widget') ? string(input, 'widget_code') : undefined;
        this.upsert({
          id: n,
          kind: 'step',
          step: string(event, 'id') ?? String(n),
          tool: string(event, 'tool') ?? 'other',
          title,
          summary,
          status: string(event, 'status') ?? 'running',
          ...(detail ? { detail } : {}),
          ...(command ? { command } : {}),
          ...(paths.length ? { paths } : {}),
          ...(toolName ? { name: toolName } : {}),
          ...(code ? { widget: { title: string(input, 'title') ?? 'widget', code } } : {}),
          ...editsOf(string(event, 'name'), input),
        });
        if (this.working) this.step = summary || title;
        break;
      }
      case 'tool.update': {
        if (!this.patch(event)) this.unplaced(event);
        break;
      }
      case 'plan':
        this.planAt = n;
        this.plan = objects(event, 'entries').flatMap((entry) => {
          const text = string(entry, 'text');
          return text === undefined ? [] : [{ text, status: string(entry, 'status') ?? 'pending' }];
        });
        break;
      case 'approval': {
        const approval = parseApproval(event.approval);
        if (approval) this.upsert({ id: n, kind: 'approval', approval });
        break;
      }
      case 'answered': {
        this.failure = undefined;
        this.asked = false;
        const id = string(event, 'id') ?? '';
        if (!this.patch(event)) this.unplaced(event);
        if (this.approval?.id === id) this.approval = null;
        if (!this.working && !this.approval && !this.starting && this.waiting.length)
          this.deliver(this.waiting.shift()!);
        break;
      }
      case 'turn': {
        const started = event.state === 'started';
        if (!started) this.clearStream();
        // The start is the event's own time: read back from the log later, now is only when it was read.
        const at = started ? Date.parse(string(event, 'at') ?? '') : NaN;
        this.turnStarted = Number.isNaN(at) ? undefined : at;
        // The state came before the log was read back: an approval it says is waiting leaves nothing being done.
        this.setWorking(started && !this.approval);
        const usage = usageOf(object(event, 'usage'));
        if (event.state === 'ended' && usage) this.upsert({ id: n, kind: 'turn', usage });
        break;
      }
      case 'subagent': {
        const subagent = parseSubagent(event);
        if (!subagent) break;
        const index = this.items.findIndex((item) => item.kind === 'subagent' && item.subagent.id === subagent.id);
        if (index >= 0) this.items[index] = { id: this.items[index]!.id, kind: 'subagent', subagent };
        else this.items.push({ id: n, kind: 'subagent', subagent });
        break;
      }
      case 'cleared':
        this.clearStream();
        this.upsert({ id: n, kind: 'cleared' });
        break;
      case 'notice': {
        const code = string(event, 'code'),
          runtime = string(event, 'runtime'),
          text = string(event, 'text') ?? '';
        if (text || code)
          this.upsert({ id: n, kind: 'notice', text, ...(code ? { code } : {}), ...(runtime ? { runtime } : {}) });
        break;
      }
    }
  }
}
