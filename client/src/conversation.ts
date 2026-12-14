import { type ConversationFeature, protocolVersion } from '@murmello/contract';
import {
  type Approval,
  type EngineClient,
  type Json,
  number,
  object,
  objects,
  record,
  type Socket,
  string,
  strings,
} from '@murmello/contract/client';

export type Option = Approval['options'][number];
export type Question = NonNullable<Approval['questions']>[number];
export type Answers = Record<string, string[]>;
export const allows = (option: Option) => option.kind.startsWith('allow');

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

export type Item =
  | {
      id: number;
      kind: 'user';
      text: string;
      ids?: string[];
      from?: { agent: string; name: string; handle: string };
      mark?: string;
    }
  | { id: number; kind: 'message'; text: string; mark?: string }
  | { id: number; kind: 'command'; name: string; text: string }
  | { id: number; kind: 'thought'; text: string }
  | {
      id: number;
      kind: 'step';
      step: string;
      tool: string;
      title: string;
      summary: string;
      status: string;
      detail?: string;
      command?: string;
      exitCode?: number;
      durationMs?: number;
      paths?: string[];
      published?: string[];
      name?: string;
      widget?: { title: string; code: string };
      edits?: { path: string; before: string; after: string }[];
    }
  | { id: number; kind: 'turn'; usage: TurnUsage }
  | {
      id: number;
      kind: 'approval';
      approval: Approval;
      answered?: { option: string; by?: string; answers?: Answers };
    }
  | { id: number; kind: 'subagent'; subagent: Subagent }
  | { id: number; kind: 'cleared' }
  | { id: number; kind: 'rewound'; files: 'restored' | 'kept' | 'unavailable'; changed?: number }
  | { id: number; kind: 'notice'; text: string; code?: string; runtime?: string };

export type TurnUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
  durationMs?: number;
  model?: string;
};

export type Command = { name: string; description: string; hint?: string; builtin?: boolean; aliases?: string[] };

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
export type PanelRow = { label: string; value?: string; note?: string; meter?: number; tone?: 'good' | 'warn' | 'bad' };
export type PanelSection = { title?: string; rows: PanelRow[] };
export type Panel = { name: PanelName; sections: PanelSection[] };
export type BackgroundTask = {
  id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  startedAt?: string;
  endedAt?: string;
  output?: string;
};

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
export type McpServer = {
  name: string;
  status: string;
  tools?: number;
  version?: string;
  error?: string;
  type?: string;
  scope?: string;
};

export type ContextUsage = {
  used: number;
  size: number;
  parts?: { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' }[];
  files?: { path: string; tokens: number }[];
  skills?: { name: string; tokens: number }[];
  servers?: { name: string; tokens: number }[];
};
export type Mode = { id: string; name: string; description?: string };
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

type Sent = { text: string; id?: string };
const takeBackWait = 15_000;
const rewindWait = 60_000;
const panelWait = 20_000;
const mcpActWait = 30_000;
const asideWait = 90_000;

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
  items: Item[] = [];
  streaming = '';
  thinking = '';
  working = false;
  step?: string | undefined;
  turnStarted?: number | undefined;
  approval: Approval | null = null;
  refusal?: string | undefined;
  failure?: string | undefined;
  unavailable?: string | undefined;
  starting?: string | undefined;
  connected = false;
  loaded = false;
  agent?: { id: string; name: string } | undefined;
  task: { name: string; summary: string } | null = null;
  plan: PlanEntry[] = [];
  held = 0;
  queue: { id: string; text: string }[] = [];
  queues = false;
  rewinds = false;
  pageSize: number | undefined;
  earlier = false;
  readingEarlier = false;
  private first = 0;
  private orphans: Json[] = [];
  usage?: ContextUsage | undefined;
  tellsContext = false;
  mcp?: McpServer[] | undefined;
  listsMcp = false;
  actsOnMcp = false;
  panels = false;
  asides = false;
  listsTasks = false;
  tasks: BackgroundTask[] | undefined;
  takesIds = false;
  steers = false;
  answersQuestions = false;
  choosesModel = false;
  mode?: string | undefined;
  modes: Mode[] = [];
  commands: Command[] = [];
  models: Choice[] = [];
  model?: string | undefined;
  effort?: string | undefined;
  efforts: Choice[] = [];
  fast: boolean | null = null;

  private asked = false;
  private hostMode?: string | undefined;
  private listedModel?: string | undefined;
  private hostModel?: string | undefined;
  private hostEffort?: string | undefined;
  private waiting: Sent[] = [];
  private last = 0;
  private socket: Socket | null = null;
  private stopped = true;
  private generation = 0;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pending: Sent[] = [];
  private unconfirmed: Sent[] = [];
  private handed: Sent[] = [];
  private unsure: Sent[] = [];
  private hostLast = 0;
  private sentAfter = Number.MAX_SAFE_INTEGER;
  private listeners = new Set<() => void>();
  private notifyQueued = false;
  private answering: Json[] = [];
  private gone: { after: number; before: number }[] = [];
  private planAt = 0;
  private takingBack = new Map<string, (withdrawn: boolean) => void>();
  private rewinding: { event: number; done: (rewound: boolean) => void }[] = [];
  private panelsAsked: { name: PanelName; done: (panel: Panel | null) => void }[] = [];
  private mcpActing: ((done: boolean) => void)[] = [];
  private asidesAsked: { id: string; done: (answer: string | null) => void }[] = [];

  private readonly client: EngineClient;
  readonly agentID: string;

  constructor(client: EngineClient, agentID: string) {
    this.client = client;
    this.agentID = agentID;
  }

  get queued(): string[] {
    return this.waiting.map((message) => message.text);
  }

  get outgoing(): string[] {
    const queued = new Set(this.queue.map((message) => message.id));
    return [...this.unsure, ...this.unconfirmed, ...this.pending]
      .filter((message) => message.id === undefined || !queued.has(message.id))
      .map((message) => message.text);
  }

  get lastEvent(): number {
    return this.last;
  }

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
    if (this.last < this.hostLast) setTimeout(notify, 16);
    else queueMicrotask(notify);
  }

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

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.unavailable = undefined;
    const run = ++this.generation;
    if (this.pageSize && this.last === 0)
      void this.readLatest(this.pageSize).then(() => {
        if (run === this.generation && !this.stopped) this.open(run);
      });
    else this.open(run);
  }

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
    } catch {}
  }

  async readEarlier(): Promise<void> {
    if (!this.earlier || this.readingEarlier || this.first <= 1) return;
    this.readingEarlier = true;
    this.changed();
    try {
      const page = await this.client.conversationEvents(this.agentID, {
        before: this.first,
        limit: this.pageSize ?? 200,
      });
      const older = new Conversation(this.client, this.agentID);
      older.gone = this.gone;
      for (const event of page.events as unknown as Json[]) {
        const n = number(event, 'n');
        if (n === undefined || n >= this.first) continue;
        older.handle(n, event);
      }
      const newer = new Set(this.items.flatMap((item) => (item.kind === 'subagent' ? [item.subagent.id] : [])));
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

  private settle() {
    if (!this.unsure.length || !this.connected || this.last < this.hostLast || this.working || this.approval) return;
    this.waiting = [...this.unsure, ...this.waiting];
    this.unsure = [];
    this.deliver(this.waiting.shift()!);
  }

  send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    this.failure = undefined;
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

  unqueue(index: number, text?: string): boolean {
    if (index < 0 || index >= this.waiting.length || (text !== undefined && this.waiting[index]!.text !== text))
      return false;
    this.waiting.splice(index, 1);
    this.changed();
    return true;
  }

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

  sendNow(id: string) {
    if (!this.queues || !this.queue.some((message) => message.id === id)) return;
    this.write({ type: 'send-now', id });
  }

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

  private abandon() {
    for (const done of [...this.takingBack.values()]) done(false);
    this.takingBack.clear();
    for (const waiting of [...this.rewinding]) waiting.done(false);
    for (const waiting of [...this.panelsAsked]) waiting.done(null);
    for (const done of [...this.mcpActing]) done(false);
    for (const waiting of [...this.asidesAsked]) waiting.done(null);
  }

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

  askTasks(): boolean {
    if (this.socket?.readyState !== OPEN || !this.listsTasks) return false;
    this.write({ type: 'tasks' });
    return true;
  }

  stopTask(id: string) {
    if (!this.listsTasks) return;
    this.write({ type: 'task.stop', id });
  }

  answer(approval: string, option: string) {
    this.give({ type: 'answer', approval, option });
  }

  answerQuestions(approval: string, answers: Answers) {
    this.give({ type: 'answer', approval, answers });
  }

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

  cancel() {
    this.write({ type: 'cancel' });
  }

  setMode(id: string): boolean {
    if (this.socket?.readyState !== OPEN || !this.modes.some((mode) => mode.id === id) || id === this.mode)
      return false;
    this.failure = undefined;
    this.mode = id;
    this.write({ type: 'mode', mode: id });
    this.changed();
    return true;
  }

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

  askMcp(): boolean {
    if (this.socket?.readyState !== OPEN || !this.listsMcp) return false;
    this.write({ type: 'mcp' });
    return true;
  }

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
      const wait =
        this.attempt === 0 ? (event.code === 1012 ? 0 : 300) : Math.min(30, 2 ** Math.min(this.attempt, 5)) * 1000;
      this.attempt += 1;
      this.retry = setTimeout(() => void this.client.relocate().then(() => this.open(run)), wait);
    };
  }

  private refused(code: string, reason: string | undefined, socket: Socket) {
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
    if (ended && !this.approval && !this.starting && this.waiting.length) this.deliver(this.waiting.shift()!);
  }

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

  private unplaced(event: Json) {
    if (this.first > 1) this.orphans.push(event);
  }

  private upsert(item: Item) {
    const index = this.items.findIndex((each) => each.id === item.id);
    if (index >= 0) this.items[index] = item;
    else this.items.push(item);
  }

  private confirm(n: number, mine: string, ids: string[]) {
    const isIt = (message: Sent) => message.id !== undefined && ids.includes(message.id);
    if (ids.length && [...this.unsure, ...this.unconfirmed, ...this.pending, ...this.waiting].some(isIt)) {
      this.unsure = this.unsure.filter((message) => !isIt(message));
      this.unconfirmed = this.unconfirmed.filter((message) => !isIt(message));
      this.pending = this.pending.filter((message) => !isIt(message));
      this.waiting = this.waiting.filter((message) => !isIt(message));
    } else if (this.unsure.length || this.unconfirmed.length) {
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
        const at = started ? Date.parse(string(event, 'at') ?? '') : NaN;
        this.turnStarted = Number.isNaN(at) ? undefined : at;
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
