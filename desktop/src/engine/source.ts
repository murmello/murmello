import type { Conversation, EngineEvents } from '@murmello/client';
import type { MachineView } from '../../shell/bridge.ts';
import { type Happened, notifyHappened } from '../lib/notify.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { changesView } from '../model/changes-view.ts';
import type { AgentFiles } from '../model/files.ts';
import { listing, preview, searchResult } from '../model/files-model.ts';
import { WORKSPACE_PROFILE } from '../model/profiles.ts';
import { noteSent } from '../model/sent.ts';
import type { BranchOutcome, Source, TerminalLink, TerminalWait } from '../model/source.ts';
import { createStore } from '../model/store.ts';
import type {
  Agent,
  AgentStatus,
  Branch,
  ChangedFile,
  ChangesShown,
  DiffLine,
  EndedAgent,
  FaceTint,
  GitWorktree,
  PullRequestBrief,
  PullRequestInfo,
  PullRequestShown,
  Runtime,
  RuntimeUpdate,
  TerminalInfo,
  WorkflowRun,
  Workspace,
  WorktreeState,
  World,
} from '../model/types.ts';
import { agentsShown, rememberFolder, ui } from '../model/ui.ts';
import type { BrowserSource } from '../model/web.ts';
import { errorWords } from '../model/words.ts';
import { conversationOf } from './chat.ts';
import {
  agentPath,
  call,
  EngineError,
  engineOf,
  engineOfAgent,
  machineOfAgent,
  machinesNow,
  onMachines,
  placeAgent,
  socket,
} from './client.ts';
import { type Json, number, object, objects, string, strings } from './json.ts';
import { profileSource } from './profiles.ts';

/**
 * The world as this machine's engine keeps it, and what the person does to it, each through the engine's routes
 * (`contract/openapi.json`): its agents, read once and then kept as its events say (`/v1/events`); each agent's
 * conversation, open while it shows or waits; and the workspace of the agent on screen (its changes, branches,
 * worktree, shells), read as it shows and again after each of its turns.
 */

/** How many of a conversation's latest events it opens with, and how many more each scroll up reads. */
const PAGE = 200;
/** At most this many conversations stay open at once: the agents on screen and those waiting on the person first. */
const OPEN_AT_MOST = 8;
/** How often the workspace on screen is read again while it shows. */
const WORKSPACE_EVERY = 5_000;

const emptyWorkspace = (): Workspace => ({
  changes: [],
  branches: [],
  terminals: [],
  page: null,
  unpushed: 0,
  commits: [],
  worktree: null,
});

/** An agent's face: one of five tints, the same every time for its id. */
function faceOf(id: string): FaceTint {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
  return ((sum % 5) + 1) as FaceTint;
}

const DAY = 86_400_000;

const ms = (iso: string | undefined): number | null => {
  const at = Date.parse(iso ?? '');
  return Number.isNaN(at) ? null : at;
};

/** A shell's place among an agent's: `shell` 1, `shell-2` 2 … */
const shellNumber = (name: string) => (name === 'shell' ? 1 : Number(name.slice(6)) || 1);
const shellName = (number: number) => (number === 1 ? 'shell' : `shell-${number}`);
const shellTitle = (name: string) => (name === 'shell' ? 'Shell' : `Shell ${shellNumber(name)}`);

/** A repository's changes as the Changes tab shows them: each file new, edited or deleted, its lines numbered as the
 *  file has them now (a removed line by where it was). A file the engine cut has its counts and no lines. */
function changesOf(changes: Json | undefined): ChangedFile[] {
  return objects(changes, 'files').map((file) => {
    const lines: DiffLine[] = [];
    const hunks: { header: string; at: number }[] = [];
    for (const hunk of objects(file, 'hunks')) {
      hunks.push({ header: string(hunk, 'header') ?? '', at: lines.length });
      let old = number(hunk, 'oldStart') ?? 0;
      let now = number(hunk, 'newStart') ?? 0;
      for (const line of objects(hunk, 'lines')) {
        const text = string(line, 'text') ?? '';
        const kind = string(line, 'kind');
        if (kind === 'added') lines.push({ kind: 'plus', n: now++, text });
        else if (kind === 'removed') lines.push({ kind: 'minus', n: old++, text });
        else {
          lines.push({ kind: 'same', n: now, text });
          old++;
          now++;
        }
      }
    }
    const status = string(file, 'status');
    return {
      path: string(file, 'path') ?? '',
      status: status === 'added' ? 'new' : status === 'deleted' ? 'deleted' : 'edited',
      added: number(file, 'additions') ?? 0,
      removed: number(file, 'deletions') ?? 0,
      lines,
      ...(hunks.length ? { hunks } : {}),
      ...(file.cut === true ? { cut: true } : {}),
    };
  });
}

/** A repository's branches, the one its folder is on first: its own, then those only on origin, as `origin/<name>`. */
function branchesOf(listed: Json | undefined): Branch[] {
  const current = string(listed, 'current');
  const all = objects(listed, 'branches');
  const own = all
    .filter((each) => each.local === true)
    .sort((a, b) => Number(string(b, 'name') === current) - Number(string(a, 'name') === current))
    .map((each) => ({
      name: string(each, 'name') ?? '',
      remote: false,
      upstream: string(each, 'upstream') ?? null,
      ahead: number(each, 'ahead') ?? 0,
      behind: number(each, 'behind') ?? 0,
    }));
  const theirs = all
    .filter((each) => each.local !== true && each.remote === true)
    .map((each) => ({
      name: `origin/${string(each, 'name') ?? ''}`,
      remote: true,
      upstream: null,
      ahead: 0,
      behind: 0,
    }));
  return [...own, ...theirs];
}

function worktreeOf(json: Json | undefined): WorktreeState | null {
  if (!json) return null;
  const finish = string(json, 'finish'),
    method = string(json, 'method');
  return {
    branch: string(json, 'branch') ?? '',
    base: string(json, 'base') ?? '',
    ahead: number(json, 'ahead') ?? 0,
    behind: number(json, 'behind') ?? 0,
    changed: number(json, 'changed') ?? 0,
    conflicts: strings(json, 'conflicts'),
    finish: finish === 'turn' || finish === 'keep' ? finish : 'ask',
    method: method === 'squash' ? 'squash' : 'merge',
  };
}

function runtimeOf(json: Json): Runtime {
  return {
    type: string(json, 'type') ?? '',
    name: string(json, 'name') ?? string(json, 'type') ?? '',
    installed: string(json, 'installed') ?? null,
    usable: json.usable === true || (string(json, 'installed') !== undefined && strings(json, 'drives').length > 0),
    models: objects(json, 'models').map((model) => {
      const efforts = strings(model, 'efforts');
      return {
        id: string(model, 'id') ?? '',
        name: string(model, 'name') ?? '',
        ...(efforts.length ? { efforts } : {}),
      };
    }),
    modes: objects(json, 'modes').map((mode) => ({
      id: string(mode, 'id') ?? '',
      name: string(mode, 'name') ?? '',
      means: string(mode, 'description') ?? '',
    })),
    defaultMode: string(json, 'defaultMode') ?? '',
    sandbox: json.sandbox === true,
    update: updateOf(object(json, 'update')),
  };
}

function updateOf(json: Json | undefined): RuntimeUpdate | null {
  if (!json) return null;
  const held = object(json, 'held');
  return {
    auto: json.auto === true,
    checking: json.checking === true,
    held: held ? { version: string(held, 'version') ?? '', reason: string(held, 'reason') ?? '' } : null,
    checkedAt: ms(string(json, 'checkedAt')),
    problem: string(json, 'problem') ?? null,
  };
}

export function createEngineSource(): Source {
  const world = createStore<World>({
    engine: { reached: false, problem: null, version: null },
    agents: [],
    ended: [],
    workspaceAgent: null,
    conversations: {},
    workspaces: {},
    runtimes: [],
    machines: [],
  });
  /** The engines' records, by id, as they last said them, and the machine each is on. */
  const records = new Map<string, Json>();
  const recordMachine = new Map<string, string>();
  /** Each machine's engine's version, as it last said it. */
  const versions = new Map<string, string>();
  /** How many days each machine's engine keeps an agent that ended, where it removes them. */
  const keptDays = new Map<string, number>();
  const open = new Map<string, { conversation: Conversation; stop: () => void }>();
  /** The branch each agent's changes are compared with, where the person chose one. */
  const bases = new Map<string, string>();
  /** The commit each agent's Changes shows alone, where the person chose one. */
  const shownBy = new Map<string, ChangesShown>();
  /** The shells opened here and not seen by the engine yet. */
  const opened = new Map<string, Set<string>>();

  const says = (error: unknown) =>
    error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.';
  const report = (error: unknown) => toast(says(error));
  /** Does something of the engine's; a refusal is said where the person sees it. */
  const act = (work: () => Promise<unknown>) => {
    void work().catch(report);
  };

  // The agents as the interface shows them, from the engine's records and their open conversations.

  function agentOf(record: Json): Agent {
    const id = string(record, 'id') ?? '';
    const held = open.get(id)?.conversation;
    const state = string(record, 'state') ?? 'idle';
    const waitingTerminals = objects(record, 'waitingTerminals').map((each) => ({
      session: string(each, 'session') ?? 'shell',
      since: ms(string(each, 'since')),
    }));
    const status: AgentStatus =
      state === 'waiting-user' || waitingTerminals.length || held?.openApproval
        ? 'needs-you'
        : state === 'running' || state === 'starting' || held?.working
          ? 'working'
          : 'idle';
    const worktree = object(record, 'worktree');
    const runtimeType = string(object(record, 'runtime'), 'type') ?? 'claude-code';
    const runtime = world.get().runtimes.find((each) => each.type === runtimeType);
    const workspace = world.get().workspaces[id];
    const branch = string(worktree, 'branch') ?? workspace?.branches.find((each) => !each.remote)?.name ?? '';
    const created = state === 'created';
    const midTurn = state === 'running' || state === 'waiting-user';
    const profile = string(record, 'profile');
    return {
      id,
      name: string(record, 'name') ?? id,
      face: faceOf(id),
      machine: recordMachine.get(id) ?? 'this',
      status,
      folder: string(record, 'folder') ?? '',
      place: string(worktree, 'path') ?? string(record, 'folder') ?? '',
      branch,
      // The person's choice, else what the engine compared with: the usual base.
      base: bases.get(id) ?? workspace?.base ?? '',
      waitingTerminals,
      worktree: !!worktree,
      runtime: runtimeType,
      // Its model by name, as the picker lists it.
      model: (held?.models.find((each) => each.id === held.model)?.name ?? held?.model) || '',
      mode: held?.mode ?? runtime?.defaultMode ?? '',
      again: { words: created ? 'Start' : 'Restart', blocked: null, midTurn },
      notices: objects(record, 'notices').map((notice) => ({
        code: string(notice, 'code') ?? '',
        path: string(notice, 'path') ?? '',
        at: ms(string(notice, 'at')) ?? 0,
      })),
      ...(profile ? { profile } : {}),
    };
  }

  function endedOf(record: Json): EndedAgent {
    const id = string(record, 'id') ?? '';
    // One that ended on an engine that keeps no time for it counts from its last change.
    const endedAt = ms(string(record, 'endedAt')) ?? ms(string(record, 'updatedAt'));
    const unlanded = string(record, 'unlanded');
    const holds = unlanded === 'changes' || unlanded === 'commits' ? unlanded : null;
    const days = keptDays.get(recordMachine.get(id) ?? 'this');
    return {
      id,
      name: string(record, 'name') ?? id,
      face: faceOf(id),
      folder: string(record, 'folder') ?? '',
      endedAt,
      worktree: !!object(record, 'worktree'),
      holds,
      removedAt: holds || !days || endedAt === null ? null : endedAt + days * DAY,
    };
  }

  /** Whether a record is a Workspace agent's: every agent on that profile is one. */
  const onWorkspace = (record: Json | undefined) => string(record, 'profile') === WORKSPACE_PROFILE;

  /** The world's agents again, from the records: those running or idle newest first, those ended apart. A Workspace
   *  agent is among neither: this machine's newest that hasn't ended is the side chat. */
  function showAgents() {
    const sorted = [...records.values()].sort((a, b) =>
      (string(b, 'createdAt') ?? '').localeCompare(string(a, 'createdAt') ?? ''),
    );
    const side = sorted.find(
      (record) =>
        onWorkspace(record) &&
        string(record, 'state') !== 'ended' &&
        recordMachine.get(string(record, 'id') ?? '') === 'this',
    );
    const all = sorted.filter((record) => !onWorkspace(record));
    const ended = all.filter((record) => string(record, 'state') === 'ended');
    world.set((state) => ({
      ...state,
      agents: all.filter((record) => string(record, 'state') !== 'ended').map(agentOf),
      ended: ended.map(endedOf).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)),
      workspaceAgent: side ? agentOf(side) : null,
    }));
    keepOpen();
  }

  /** This machine's coding agents, as the engine says them. */
  const runtimesOf = (listed: unknown) =>
    // The engine's `terminal` runtime is a program in a terminal, with no conversation, which is all this app makes
    // agents of: it isn't offered here.
    objects(listed, 'runtimes')
      .filter((each) => string(each, 'surface') !== 'terminal')
      .map(runtimeOf);

  let watching: number | undefined;
  /** How many times the coding agents are read again for the models of one that hasn't said them: forty seconds, a
   *  little longer than the engine waits for them itself. */
  const MODEL_LOOKS = 20;
  let modelLooks = 0;
  /** Reads this machine's coding agents again in a moment while something is still to come: the outcome of a look for
   *  a newer release, or the models of one the engine hasn't asked yet. It asks as it starts, which takes a few
   *  seconds, so a window opened with its engine would otherwise offer no model until it is loaded again. */
  function watchRuntimes(runtimes: Runtime[]) {
    window.clearTimeout(watching);
    const unsaid = runtimes.some((each) => each.installed && each.usable && !each.models.length);
    if (!unsaid) modelLooks = 0;
    if (runtimes.some((each) => each.update?.checking) || (unsaid && modelLooks++ < MODEL_LOOKS))
      watching = window.setTimeout(readRuntimes, 2000);
  }
  /** This machine's coding agents read again. */
  async function readRuntimes() {
    const runtimes = runtimesOf(await call('GET', '/v1/runtimes', undefined, 'this').catch(() => null));
    if (!runtimes.length) return;
    world.set((state) => ({ ...state, runtimes }));
    watchRuntimes(runtimes);
  }

  /** A machine's records again, whole: those it no longer has are gone. */
  async function readAll(machine: string) {
    try {
      const [engine, runtimes, agents] = await Promise.all([
        call('GET', '/v1/engine', undefined, machine),
        call('GET', '/v1/runtimes', undefined, machine),
        call('GET', '/v1/agents', undefined, machine),
      ]);
      forget(machine);
      for (const record of objects(agents, 'agents')) keep(record, machine);
      versions.set(machine, string(engine, 'version') ?? '');
      const days = number(engine, 'endedKeptDays');
      if (days) keptDays.set(machine, days);
      else keptDays.delete(machine);
      if (machine === 'this') {
        const listed = runtimesOf(runtimes);
        world.set((state) => ({
          ...state,
          engine: {
            reached: true,
            problem: null,
            version: string(engine, 'version') ?? null,
            ...(days ? { keptDays: days } : {}),
          },
          runtimes: listed,
        }));
        modelLooks = 0;
        watchRuntimes(listed);
      }
      showMachines();
      showAgents();
      // The agent open when the window loaded is shown before its record is known: its workspace is read now it is.
      for (const agent of shownAgents()) if (!world.get().workspaces[agent]) void readWorkspace(agent);
    } catch (error) {
      if (machine === 'this')
        world.set((state) => ({ ...state, engine: { reached: false, problem: says(error), version: null } }));
    }
  }

  function keep(record: Json, machine: string) {
    const id = string(record, 'id');
    if (!id) return;
    records.set(id, record);
    recordMachine.set(id, machine);
    placeAgent(id, machine);
  }

  /** A machine's records dropped: it was read again, or it can't be reached. */
  function forget(machine: string) {
    for (const [id, on] of recordMachine)
      if (on === machine) {
        records.delete(id);
        recordMachine.delete(id);
      }
  }

  // Each machine's engine's events: each record as it changes. The client follows them across lost connections and
  // resumes where it was; where it can't, or the engine says more changed than it kept, everything is read again.

  const links = new Map<string, { url: string; events: EngineEvents }>();

  function onEvent(machine: string, event: Json) {
    if (event.type === 'agent') {
      const record = object(event, 'agent');
      const id = string(record, 'id');
      if (!record || !id) return;
      const was = string(records.get(id), 'state');
      keep(record, machine);
      const now = string(record, 'state');
      // A turn ended: what it changed is read again.
      if ((was === 'running' || was === 'waiting-user') && now === 'idle' && shownAgents().includes(id))
        void readWorkspace(id);
      showAgents();
    } else if (event.type === 'agent.waiting' || event.type === 'agent.failed') {
      // The Workspace agent has no page of its own for a notification to open: its chat says it.
      if (!onWorkspace(records.get(string(object(event, 'agent'), 'id') ?? ''))) notifyHappened(event as Happened);
    } else if (event.type === 'agent.removed') {
      const id = string(event, 'id');
      if (id) {
        records.delete(id);
        recordMachine.delete(id);
      }
      showAgents();
    }
  }

  function followEvents(machine: string, url: string) {
    links.get(machine)?.events.close();
    const engine = engineOf(machine);
    if (!engine) return;
    let first = true;
    const events = engine.events({
      // The lists are read once, as the stream first opens; after that only what the stream says changes them.
      onOpen: () => {
        if (first) void readAll(machine);
        first = false;
      },
      onResync: () => void readAll(machine),
      onEvent: (event) => onEvent(machine, event as unknown as Json),
    });
    links.set(machine, { url, events });
  }

  function unfollow(machine: string) {
    const held = links.get(machine);
    if (!held) return;
    links.delete(machine);
    held.events.close();
  }

  /** The machines as the interface shows them, with what each engine said of itself. */
  function showMachines(views: MachineView[] = machinesNow()) {
    world.set((state) => ({
      ...state,
      machines: views.map((view) => ({
        id: view.id,
        name: view.name,
        kind: view.kind,
        host: view.host,
        state: view.state,
        problem: view.problem,
        needs: view.needs ?? null,
        missing: view.missing,
        version: view.url ? (versions.get(view.id) ?? null) : null,
      })),
    }));
  }

  /** Follows each machine reached, from the moment it is, and lets go of each one lost or removed. */
  function machinesChanged(views: MachineView[]) {
    for (const view of views) {
      const held = links.get(view.id);
      if (view.url && held?.url !== view.url) followEvents(view.id, view.url);
      if (!view.url && held) {
        unfollow(view.id);
        forget(view.id);
        showAgents();
      }
    }
    for (const machine of [...links.keys()])
      if (!views.some((view) => view.id === machine)) {
        unfollow(machine);
        forget(machine);
        showAgents();
      }
    const here = views.find((view) => view.id === 'this');
    world.set((state) => ({
      ...state,
      engine: { ...state.engine, reached: !!here?.url, problem: here?.problem ?? null },
    }));
    showMachines(views);
  }
  onMachines(machinesChanged);
  machinesChanged(machinesNow());

  // Conversations: open for the agents on screen and those waiting, the rest closed.

  /** The agents the window shows now: the one open, and the one beside it. */
  function shownAgents(): string[] {
    return agentsShown(ui.get());
  }

  function conversationFor(agent: string): Conversation {
    const held = open.get(agent);
    if (held) return held.conversation;
    const engine = engineOfAgent(agent);
    if (!engine) throw new EngineError('engine_unreachable');
    const conversation = engine.conversation(agent);
    // A long conversation opens at its latest events; the rest is read as the person scrolls up.
    conversation.pageSize = PAGE;
    const draw = () => {
      world.set((state) => ({
        ...state,
        conversations: { ...state.conversations, [agent]: conversationOf(conversation) },
      }));
      const record = records.get(agent);
      if (record)
        world.set((state) => ({
          ...state,
          agents: state.agents.map((each) => (each.id === agent ? agentOf(record) : each)),
          ...(state.workspaceAgent?.id === agent ? { workspaceAgent: agentOf(record) } : {}),
        }));
    };
    // A reply that streams changes the conversation many times a second, more often than the screen draws. The page
    // is told once a frame, with everything there is by then. A window that is hidden draws no frames and still has
    // to know (a turn that ended is said to the person), so a short wait tells it when no frame comes.
    let frame = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const told = () => {
      cancelAnimationFrame(frame);
      clearTimeout(wait);
      frame = 0;
      wait = undefined;
      draw();
    };
    const show = () => {
      if (frame || wait !== undefined) return;
      frame = requestAnimationFrame(told);
      wait = setTimeout(told, 120);
    };
    const unsubscribe = conversation.subscribe(show);
    conversation.start();
    open.set(agent, {
      conversation,
      stop: () => {
        unsubscribe();
        cancelAnimationFrame(frame);
        clearTimeout(wait);
        conversation.stop();
      },
    });
    return conversation;
  }

  /** How many views of the Workspace agent's chat show now. */
  let sideViews = 0;

  function keepOpen() {
    const side = sideViews > 0 ? world.get().workspaceAgent?.id : undefined;
    const shown = [...shownAgents(), ...(side ? [side] : [])];
    const waiting = world
      .get()
      .agents.filter((agent) => agent.status === 'needs-you')
      .map((agent) => agent.id);
    const wanted = [...new Set([...shown, ...waiting])]
      .filter((id) => records.has(id) && string(records.get(id), 'state') !== 'ended')
      .slice(0, OPEN_AT_MOST);
    for (const id of wanted) conversationFor(id);
    for (const [id, held] of open) {
      if (!wanted.includes(id)) {
        held.stop();
        open.delete(id);
      }
    }
  }

  // The workspace of the agent on screen: read as it shows, every few seconds while it does, and after each turn.

  /** Each agent's read under way, done once nothing more was asked of it. */
  const reading = new Map<string, Promise<void>>();
  /** Asked for while being read: what it is read with (the base, what is shown, whitespace hidden or not) may have
   *  changed since that read began, so it is read once more after. */
  const readAgain = new Set<string>();
  /** Reads an agent's workspace. The answer is done after a read that began no earlier than the ask, so what the world
   *  holds then is no older than it. */
  function readWorkspace(agent: string): Promise<void> {
    if (!records.has(agent)) return Promise.resolve();
    const under = reading.get(agent);
    if (under) {
      readAgain.add(agent);
      return under;
    }
    const whole = (async () => {
      try {
        do {
          readAgain.delete(agent);
          await readOnce(agent);
        } while (readAgain.has(agent));
      } finally {
        reading.delete(agent);
      }
    })();
    reading.set(agent, whole);
    return whole;
  }

  /** A read's answer, or the engine's code for why it has none. */
  const tried = (asked: Promise<unknown>): Promise<{ said: unknown } | { code: string }> =>
    asked.then(
      (said) => ({ said }),
      (error: unknown) => ({ code: error instanceof EngineError ? error.code : 'engine_unreachable' }),
    );

  /** One read of an agent's workspace: its changes, branches, shells and worktree, each asked apart. A part that was
   *  read replaces what was known of it; a part whose read failed stays as it was known, so one lost answer never
   *  empties the list of changes or takes a shell from its tab. */
  async function readOnce(agent: string) {
    const base = bases.get(agent);
    const shown = shownBy.get(agent) ?? { kind: 'all' as const };
    const query = new URLSearchParams({
      repository: '.',
      ...(base ? { base } : {}),
      ...(shown.kind === 'turn' ? { turn: 'true' } : {}),
      ...(shown.kind === 'uncommitted' ? { uncommitted: 'true' } : {}),
      ...(shown.kind === 'commits'
        ? { commit: shown.newest, ...(shown.oldest !== shown.newest ? { since: shown.oldest } : {}) }
        : {}),
      ...(changesView.get().hideWhitespace ? { whitespace: 'hide' } : {}),
    });
    const [changes, branches, terminals, worktree] = await Promise.all([
      tried(call('GET', agentPath(agent, `/git/changes?${query}`))),
      tried(call('GET', agentPath(agent, '/git/branches?repository=.'))),
      tried(call('GET', agentPath(agent, '/terminals'))),
      records.get(agent)?.worktree ? tried(call('GET', agentPath(agent, '/worktree'))) : null,
    ]);
    // As it is now, after the answers: a shell opened or closed meanwhile is in it.
    const was = world.get().workspaces[agent];

    const listed = 'said' in changes ? object(changes.said, 'changes') : undefined;
    const refused = 'code' in changes ? changes.code : 'git_failed';
    let changesRead: Partial<Workspace>;
    if (listed) {
      const usual = object(listed, 'usual');
      const from = string(usual, 'from');
      const began = string(object(listed, 'turn'), 'at');
      changesRead = {
        changes: changesOf(listed),
        repository: string(listed, 'repository') ?? '.',
        commits: objects(listed, 'commits').map((each) => ({
          sha: string(each, 'sha') ?? '',
          short: string(each, 'short') ?? '',
          subject: string(each, 'subject') ?? '',
          author: string(each, 'author') ?? '',
        })),
        base: string(listed, 'base') ?? null,
        usual: usual
          ? {
              base: string(usual, 'base') ?? null,
              from: from === 'pull-request' || from === 'worktree' ? from : 'default',
            }
          : null,
        turn: began ? { at: began } : null,
        branch: string(listed, 'branch') ?? null,
        shown,
        truncated: listed.truncated === true,
        changesProblem: null,
      };
    } else if (refused === 'not_a_repository') {
      changesRead = {
        changes: [],
        repository: null,
        commits: [],
        base: null,
        usual: null,
        turn: null,
        branch: null,
        shown,
        truncated: false,
        changesProblem: null,
      };
    } else {
      changesRead = { changesProblem: errorWords(refused) };
      // The commits or the branch the person chose are gone (rebased away, deleted): the choice is let go of and the
      // changes read once more without it, or no later read could succeed either.
      if (refused === 'git_commit_not_found' && shownBy.delete(agent)) readAgain.add(agent);
      if (refused === 'git_branch_not_found' && bases.delete(agent)) readAgain.add(agent);
    }

    const mine = opened.get(agent) ?? new Set<string>();
    let shells: string[];
    if ('said' in terminals) {
      shells = objects(terminals.said, 'terminals').map((each) => string(each, 'name') ?? 'shell');
      for (const name of shells) mine.delete(name);
    } else shells = was?.terminals.map((each) => each.id) ?? [];
    // Its first shell is always there: the engine opens it the first time it is named.
    const names = [...new Set(['shell', ...shells, ...mine])].sort((a, b) => shellNumber(a) - shellNumber(b));
    const terminalsShown: TerminalInfo[] = names.map((name) => ({
      id: name,
      name: shellTitle(name),
      program: null,
      port: null,
      output: was?.terminals.find((each) => each.id === name)?.output ?? '',
    }));

    const workspace: Workspace = {
      ...(was ?? emptyWorkspace()),
      ...changesRead,
      ...('said' in branches
        ? { branches: branchesOf(object(branches.said, 'branches')) }
        : branches.code === 'not_a_repository'
          ? { branches: [] }
          : {}),
      terminals: terminalsShown,
      ...(worktree === null
        ? { worktree: null }
        : 'said' in worktree
          ? { worktree: worktreeOf(object(worktree.said, 'worktree')) }
          : {}),
    };
    world.set((state) => ({ ...state, workspaces: { ...state.workspaces, [agent]: workspace } }));
    const record = records.get(agent);
    if (record)
      world.set((state) => ({
        ...state,
        agents: state.agents.map((each) => (each.id === agent ? agentOf(record) : each)),
      }));
  }

  let shownBefore: string[] = [];
  ui.subscribe(() => {
    const shown = shownAgents();
    if (shown.join() === shownBefore.join()) return;
    for (const agent of shown.filter((each) => !shownBefore.includes(each))) void readWorkspace(agent);
    shownBefore = shown;
    keepOpen();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') for (const agent of shownAgents()) void readWorkspace(agent);
  }, WORKSPACE_EVERY);
  // Leaving out the changes that are only of whitespace is the engine's to do: the agents on screen are read again
  // as that is turned on or off. The store's other fields only change how the page draws what it has.
  let whitespaceHidden = changesView.get().hideWhitespace;
  changesView.subscribe(() => {
    const hidden = changesView.get().hideWhitespace;
    if (hidden === whitespaceHidden) return;
    whitespaceHidden = hidden;
    for (const agent of shownAgents()) void readWorkspace(agent);
  });

  /** The branch an agent's changes are compared with as they show: a file is put back as that branch has it, the one
   *  the person saw it against, even where the usual base has moved since. */
  const comparedWith = (agent: string) => {
    const base = bases.get(agent) ?? world.get().workspaces[agent]?.base;
    return base ? { base } : {};
  };

  /** A git operation, then the workspace read again. */
  const git = (agent: string, method: string, path: string, body?: unknown) =>
    act(async () => {
      try {
        await call(method, agentPath(agent, path), body);
      } finally {
        await readWorkspace(agent);
      }
    });

  /** One of the branch menu's operations: how it went, once the workspace is read again. A refusal is said where the
   *  person sees it. */
  const branchGit = async (agent: string, method: string, path: string, body?: unknown): Promise<BranchOutcome> => {
    try {
      const said = await call(method, agentPath(agent, path), body);
      return (said as Json | null)?.changed === false ? 'nothing' : 'done';
    } catch (error) {
      report(error);
      return 'refused';
    } finally {
      await readWorkspace(agent);
    }
  };

  const lower = (value: string | undefined) => (value ?? '').toLowerCase();
  /** Whether a pull request is open, merged or closed, as the GitHub CLI says it. */
  const pullRequestState = (json: Json): PullRequestInfo['state'] => {
    const state = lower(string(json, 'state'));
    return state === 'merged' ? 'merged' : state === 'closed' ? 'closed' : 'open';
  };

  /** A pull request as the GitHub CLI says it (`gh pr view --json`), in the interface's words. */
  const pullRequestOf = (json: Json | undefined): PullRequestInfo | null => {
    if (!json) return null;
    const mergeable = lower(string(json, 'mergeable'));
    const review = string(json, 'reviewDecision');
    const login = (each: Json | undefined) => string(object(each, 'author'), 'login') ?? '';
    return {
      number: typeof json.number === 'number' ? json.number : 0,
      title: string(json, 'title') ?? '',
      url: string(json, 'url') ?? '',
      state: pullRequestState(json),
      draft: json.isDraft === true,
      base: string(json, 'baseRefName') ?? '',
      head: string(json, 'headRefName') ?? '',
      mergeable: mergeable === 'mergeable' ? 'mergeable' : mergeable === 'conflicting' ? 'conflicting' : 'unknown',
      review:
        review === 'APPROVED'
          ? 'approved'
          : review === 'CHANGES_REQUESTED'
            ? 'changes'
            : review === 'REVIEW_REQUIRED'
              ? 'required'
              : null,
      // A check run says its status and conclusion; a commit status says its state alone.
      checks: objects(json, 'statusCheckRollup').map((each) => {
        const said = lower(string(each, 'conclusion') || string(each, 'state') || string(each, 'status'));
        const checkState: PullRequestInfo['checks'][number]['state'] = ['success', 'neutral'].includes(said)
          ? 'pass'
          : ['failure', 'error', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(said)
            ? 'fail'
            : ['skipped', 'stale'].includes(said)
              ? 'skipped'
              : 'pending';
        return {
          name: string(each, 'name') ?? string(each, 'context') ?? 'Check',
          workflow: string(each, 'workflowName') || null,
          state: checkState,
          url: string(each, 'detailsUrl') ?? string(each, 'targetUrl') ?? null,
          started: time(each, 'startedAt'),
          ended: time(each, 'completedAt'),
        };
      }),
      reviews: objects(json, 'reviews').map((each) => ({
        author: login(each),
        state: lower(string(each, 'state')),
        body: string(each, 'body') ?? '',
        at: string(each, 'submittedAt') ?? '',
      })),
      comments: objects(json, 'comments').map((each) => ({
        author: login(each),
        body: string(each, 'body') ?? '',
        at: string(each, 'createdAt') ?? '',
        url: string(each, 'url') ?? null,
      })),
      additions: typeof json.additions === 'number' ? json.additions : 0,
      deletions: typeof json.deletions === 'number' ? json.deletions : 0,
      files: typeof json.changedFiles === 'number' ? json.changedFiles : 0,
      author: login(json),
      body: string(json, 'body') ?? '',
      opened: string(json, 'createdAt') ?? '',
      merged:
        pullRequestState(json) === 'merged'
          ? {
              at: string(json, 'mergedAt') ?? '',
              by: string(object(json, 'mergedBy'), 'login') ?? '',
              commit: string(object(json, 'mergeCommit'), 'oid') ?? null,
            }
          : null,
    };
  };

  /** A time the GitHub CLI gave, when it is one: it says a time that hasn't come as year 1. */
  const time = (json: Json, key: string): string | null => {
    const said = string(json, key);
    return said && !said.startsWith('0001-') ? said : null;
  };

  /** A workflow run as the GitHub CLI says it (`gh run list --json`), in the interface's words. */
  const workflowRunOf = (json: Json): WorkflowRun => {
    const status = lower(string(json, 'status'));
    const ended = lower(string(json, 'conclusion'));
    const state: WorkflowRun['state'] =
      status !== 'completed'
        ? status === 'in_progress'
          ? 'running'
          : 'queued'
        : ['success', 'neutral'].includes(ended)
          ? 'pass'
          : ['skipped', 'stale'].includes(ended)
            ? 'skipped'
            : ended === 'cancelled'
              ? 'cancelled'
              : 'fail';
    return {
      id: String(json.databaseId ?? string(json, 'url') ?? ''),
      workflow: string(json, 'workflowName') || string(json, 'displayTitle') || 'Workflow',
      state,
      url: string(json, 'url') ?? '',
      started: time(json, 'startedAt') ?? time(json, 'createdAt'),
      ended: status === 'completed' ? time(json, 'updatedAt') : null,
    };
  };

  /** What a pull-request route answered, as the Pull request tab shows it. */
  const pullRequestShown = (said: unknown): PullRequestShown => {
    const json = said as Json;
    return {
      pullRequest: pullRequestOf(object(json, 'pullRequest')),
      github: json.github !== false,
      branch: string(json, 'branch') ?? null,
      all: objects(json, 'pullRequests').map(
        (each): PullRequestBrief => ({
          number: typeof each.number === 'number' ? each.number : 0,
          title: string(each, 'title') ?? '',
          state: pullRequestState(each),
          draft: each.isDraft === true,
          base: string(each, 'baseRefName') ?? '',
        }),
      ),
      runs: Array.isArray(json.runs) ? objects(json, 'runs').map(workflowRunOf) : null,
    };
  };

  /** A fetch, pull or push, said when done; the workspace read again either way. */
  const remoteGit = (agent: string, op: 'fetch' | 'pull' | 'push', done: string) =>
    act(async () => {
      try {
        await call('POST', agentPath(agent, `/git/${op}`), { repository: '.' });
        toast(done);
      } finally {
        await readWorkspace(agent);
      }
    });

  /** The worktrees an answer lists; a refusal is said where the person sees it when `loud`, and answers null. */
  const worktreesOf = async (asked: Promise<unknown>, loud = false): Promise<GitWorktree[] | null> => {
    try {
      return objects((await asked) as Json, 'worktrees').map((each) => {
        const committed = number(each, 'committedAt');
        return {
          path: string(each, 'path') ?? '',
          branch: string(each, 'branch') ?? null,
          main: each.main === true,
          here: each.here === true,
          locked: each.locked === true,
          gone: each.gone === true,
          uncommitted: number(each, 'uncommitted') ?? null,
          changed: strings(each, 'changed'),
          ahead: number(each, 'ahead') ?? null,
          loose: number(each, 'loose') ?? 0,
          committedAt: committed === undefined ? null : committed * 1000,
          agents: objects(each, 'agents').map((agent) => ({
            id: string(agent, 'id') ?? '',
            name: string(agent, 'name') ?? '',
            ended: agent.state === 'ended',
          })),
          programs: strings(each, 'programs'),
        };
      });
    } catch (error) {
      if (loud) report(error);
      return null;
    }
  };

  // Shells: live over a WebSocket each, the engine opening one the first time it is named.

  function connectTerminal(agent: string, terminal: string, size: { cols: number; rows: number }): TerminalLink {
    const outputs = new Set<(bytes: Uint8Array) => void>();
    const closes = new Set<(why: string) => void>();
    const query = new URLSearchParams({ cols: String(size.cols), rows: String(size.rows) });
    const link = socket(agentPath(agent, `/terminals/${encodeURIComponent(terminal)}?${query}`));
    const encoder = new TextEncoder();
    let ended = false;
    const end = (why: string) => {
      if (ended) return;
      ended = true;
      for (const listener of [...closes]) listener(why);
    };
    if (!link) queueMicrotask(() => end('Murmello can’t reach its engine.'));
    else {
      link.binaryType = 'arraybuffer';
      link.onmessage = (message) => {
        if (message.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(message.data);
          for (const listener of [...outputs]) listener(bytes);
          return;
        }
        try {
          const said = JSON.parse(String(message.data)) as Json;
          if (said.type === 'exit') end('The shell ended.');
          else if (said.type === 'refused') end('The shell couldn’t open.');
        } catch {
          // Not one of the engine's messages.
        }
      };
      link.onclose = (event) => end(event.code === 1012 ? 'The engine is restarting.' : 'The shell closed.');
      link.onopen = () => {
        opened.set(agent, new Set([...(opened.get(agent) ?? []), terminal]));
      };
    }
    return {
      send: (text) => {
        if (link?.readyState === WebSocket.OPEN) link.send(encoder.encode(text));
      },
      resize: (cols, rows) => {
        if (link?.readyState === WebSocket.OPEN) link.send(JSON.stringify({ type: 'resize', cols, rows }));
      },
      onOutput: (listener) => {
        outputs.add(listener);
        return () => outputs.delete(listener);
      },
      onClose: (listener) => {
        closes.add(listener);
        return () => closes.delete(listener);
      },
      close: () => link?.close(1000),
    };
  }

  // The Web tab: localhost in it is this machine. An agent that works here has its ports here, reached as they are;
  // one on another machine has them there, where no Web tab reaches.

  const browser: BrowserSource = {
    unreachable: (agent) => {
      const machine = machineOfAgent(agent);
      if (machine === 'this') return null;
      const { agents, machines } = world.get();
      const who = agents.find((each) => each.id === agent)?.name ?? 'This agent';
      const where = machines.find((each) => each.id === machine)?.name ?? 'another machine';
      return `${who} works on ${where}, and localhost in a Web tab is this computer, so its servers can’t be shown here yet.`;
    },
    // The person's browser from the app; a new tab where the page is itself in a browser.
    outside: (url) => {
      if (!/^https?:\/\//i.test(url)) return;
      const app = shell();
      if (app) app.openOutside(url);
      else window.open(url, '_blank', 'noopener');
    },
  };

  function files(agent: string): AgentFiles {
    const api = agentPath(agent, '/files');
    const query = (pairs: Record<string, string | undefined>) => {
      const made = new URLSearchParams();
      for (const [key, value] of Object.entries(pairs)) if (value) made.set(key, value);
      const text = made.toString();
      return text ? `?${text}` : '';
    };
    // The panel reads a refusal's code from what it is given.
    const coded = async <T>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (error) {
        throw { code: error instanceof EngineError ? error.code : 'files_unavailable' };
      }
    };
    return {
      browse: (path, cursor, limit) =>
        coded(async () =>
          listing(
            await call(
              'GET',
              `${api}${query({ path, cursor, limit: limit === undefined ? undefined : String(limit) })}`,
            ),
          ),
        ),
      search: (text, cursor) =>
        coded(async () => searchResult(await call('GET', `${api}/search${query({ q: text, cursor })}`))),
      preview: (path) => coded(async () => preview(await call('GET', `${api}/preview${query({ path })}`))),
      write: (path, bytes, replaces) =>
        coded(async () => {
          const written = await call('PUT', `${api}/content${query({ path, replaces: replaces?.toISOString() })}`, {
            raw: new Blob([bytes as Uint8Array<ArrayBuffer>]),
          });
          const modified = new Date(string(written, 'modified') ?? '');
          return {
            size: number(written, 'size') ?? bytes.length,
            ...(Number.isNaN(modified.getTime()) ? {} : { modified }),
          };
        }),
      makeFolder: (path) =>
        coded(async () => {
          await call('POST', `${api}/folder`, { path });
        }),
    };
  }

  const record = (agent: string) => records.get(agent);

  return {
    world,
    async folders(typed, machine) {
      // An engine without the route (an older one on another machine) refuses it, and offers nothing.
      const found = await call('GET', `/v1/folders?${new URLSearchParams({ q: typed })}`, undefined, machine).catch(
        () => null,
      );
      return {
        folders: objects(found, 'folders').flatMap((each) => {
          const path = string(each, 'path');
          return path ? [{ path, repository: each.repository === true }] : [];
        }),
        indexing: found !== null && typeof found === 'object' && (found as Json).indexing === true,
      };
    },
    repository: (folder) => shell()?.folders.repository(folder) ?? Promise.resolve(null),
    thumbnail: (agent, path) =>
      machineOfAgent(agent) === 'this'
        ? (shell()?.folders.thumbnail?.(path) ?? Promise.resolve(null))
        : Promise.resolve(null),
    branches: (folder) => shell()?.folders.branches(folder) ?? Promise.resolve({ current: null, branches: [] }),
    profiles: profileSource(),
    async openWorkspaceAgent() {
      const said = await call('POST', '/v1/workspace-agent', undefined, 'this');
      const agent = object(said, 'agent');
      if (!agent || !string(agent, 'id')) throw new EngineError('invalid_request');
      keep(agent, 'this');
      showAgents();
    },
    showWorkspaceAgent(shown) {
      sideViews = Math.max(0, sideViews + (shown ? 1 : -1));
      keepOpen();
    },
    async createAgent(spec) {
      const worktree =
        spec.worktree === false
          ? false
          : {
              base: spec.worktree.base,
              ...(spec.worktree.branch ? { branch: spec.worktree.branch } : {}),
              finish: spec.worktree.finish,
              ...(spec.worktree.method ? { method: spec.worktree.method } : {}),
            };
      const machine = spec.machine ?? 'this';
      const made = await call(
        'POST',
        '/v1/agents',
        {
          runtime: spec.runtime,
          folder: spec.folder,
          ...(spec.name ? { name: spec.name } : spec.title ? { title: spec.title } : {}),
          ...(spec.mode ? { mode: spec.mode } : {}),
          worktree,
          ...(spec.sandbox ? { sandbox: true } : {}),
          ...(spec.model && (spec.model.model || spec.model.effort) ? { model: spec.model } : {}),
          ...(spec.profile ? { profile: spec.profile } : {}),
        },
        machine,
      );
      const agent = object(made, 'agent');
      const id = string(agent, 'id');
      if (!agent || !id) throw new EngineError('invalid_request');
      keep(agent, machine);
      if (!spec.forgetFolder) rememberFolder(machine, spec.folder);
      showAgents();
      // Its conversation opening starts it; its task is its first message.
      const conversation = conversationFor(id);
      if (spec.task.trim()) conversation.send(spec.task.trim());
      return id;
    },
    send: (agent, text) => {
      conversationFor(agent).send(text);
      noteSent(agent);
    },
    async setRuntimeUpdate(runtime, auto) {
      await call('PUT', `/v1/runtimes/${encodeURIComponent(runtime)}/update`, { auto }, 'this');
      await readRuntimes();
    },
    async checkRuntimeUpdate(runtime) {
      await call('POST', `/v1/runtimes/${encodeURIComponent(runtime)}/update`, undefined, 'this');
      await readRuntimes();
    },
    answer(agent, ask, answer) {
      const conversation = conversationFor(agent);
      const approval = conversation.openApproval;
      if (!approval || approval.id !== ask) return;
      const option =
        answer === 'deny'
          ? approval.options.find((each) => !each.kind.startsWith('allow'))
          : answer === 'always'
            ? (approval.options.find((each) => each.kind === 'allow_always') ??
              approval.options.find((each) => each.kind.startsWith('allow')))
            : (approval.options.find((each) => each.kind === 'allow_once') ??
              approval.options.find((each) => each.kind.startsWith('allow')));
      if (option) conversation.answer(approval.id, option.id);
    },
    choose(agent, ask, picked) {
      const conversation = conversationFor(agent);
      const approval = conversation.openApproval;
      if (!approval || approval.id !== ask) return;
      const question = approval.questions?.[0];
      if (question && conversation.answersQuestions)
        conversation.answerQuestions(approval.id, { [question.id]: [picked] });
      else {
        const option = approval.options.find((each) => each.label === picked);
        if (option) conversation.answer(approval.id, option.id);
      }
    },
    stop: (agent) => conversationFor(agent).cancel(),
    setAgent(agent, patch) {
      const conversation = conversationFor(agent);
      if (patch.mode) {
        const mode = conversation.modes.find((each) => each.id === patch.mode || each.name === patch.mode);
        if (mode) conversation.setMode(mode.id);
      }
      if (patch.model) {
        const model = conversation.models.find((each) => each.id === patch.model || each.name === patch.model);
        if (model) conversation.choose('model', model.id);
      }
      if (patch.effort) conversation.choose('effort', patch.effort);
      if (patch.fast !== undefined) conversation.setFast(patch.fast);
      if (patch.base !== undefined) {
        if (patch.base) bases.set(agent, patch.base);
        else bases.delete(agent);
        void readWorkspace(agent);
      }
    },
    switchBranch: (agent, branch) =>
      branchGit(agent, 'POST', '/git/switch', { repository: '.', branch: branch.replace(/^origin\//, '') }),
    createBranch: (agent, name, from) =>
      branchGit(agent, 'POST', '/git/branches', { repository: '.', name, from: from.replace(/^origin\//, '') }),
    renameBranch: (agent, branch, name) =>
      branchGit(agent, 'PATCH', '/git/branches', { repository: '.', branch, name }),
    deleteBranch: (agent, branch) =>
      branchGit(agent, 'DELETE', `/git/branches?${new URLSearchParams({ repository: '.', branch })}`),
    mergeBranch: (agent, from) =>
      branchGit(agent, 'POST', '/git/merge', { repository: '.', from: from.replace(/^origin\//, '') }),
    rebaseOnto: (agent, onto) =>
      branchGit(agent, 'POST', '/git/rebase', { repository: '.', onto: onto.replace(/^origin\//, '') }),
    commit: (agent, message) => git(agent, 'POST', '/git/commit', { repository: '.', message }),
    fetchGit: (agent) => remoteGit(agent, 'fetch', 'Fetched'),
    pullGit: (agent) => remoteGit(agent, 'pull', 'Pulled'),
    pushGit: (agent) => remoteGit(agent, 'push', 'Pushed'),
    worktrees: (agent) => worktreesOf(call('GET', agentPath(agent, '/git/worktrees?repository=.'))),
    addWorktree: (agent, branch, from) =>
      worktreesOf(
        call('POST', agentPath(agent, '/git/worktrees'), {
          repository: '.',
          branch,
          ...(from ? { from: from.replace(/^origin\//, '') } : {}),
        }),
        true,
      ),
    removeWorktree: (agent, path, uncommitted) => {
      const how =
        uncommitted === undefined
          ? {}
          : uncommitted === 'discard'
            ? { uncommitted: 'discard' }
            : { uncommitted: 'commit', message: uncommitted.commit };
      const asked = new URLSearchParams({ repository: '.', path, ...how });
      return worktreesOf(call('DELETE', agentPath(agent, `/git/worktrees?${asked}`)), true);
    },
    worktreeSize: async (agent, path) => {
      try {
        const asked = new URLSearchParams({ repository: '.', path });
        const said = (await call('GET', agentPath(agent, `/git/worktrees/size?${asked}`))) as Json;
        return number(said, 'bytes') ?? null;
      } catch {
        return null;
      }
    },
    pullRequest: async (agent, which) => {
      try {
        const asked = new URLSearchParams({ repository: '.', ...(which ? { number: String(which) } : {}) });
        return pullRequestShown(await call('GET', agentPath(agent, `/git/pull-request/current?${asked}`)));
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'gh_missing') return { gh: 'missing' };
        if (code === 'gh_signed_out') return { gh: 'signed-out' };
        throw error;
      }
    },
    mergePullRequest: async (agent, which, method) => {
      const said = await call('POST', agentPath(agent, '/git/pull-request/merge'), {
        repository: '.',
        method,
        number: which,
      });
      void readWorkspace(agent);
      return pullRequestShown(said);
    },
    undraftPullRequest: async (agent, which) =>
      pullRequestShown(
        await call('POST', agentPath(agent, '/git/pull-request/undraft'), { repository: '.', number: which }),
      ),
    pullRequestsReady: async (agent) => {
      const said = await call('GET', agentPath(agent, '/git/pull-request?repository=.')).catch(() => null);
      const state = string(said, 'pullRequests');
      return state === 'ready' || state === 'missing' || state === 'signed-out' ? state : null;
    },
    openPullRequest: async (agent, request) => {
      const said = await call('POST', agentPath(agent, '/git/pull-request'), {
        repository: '.',
        head: request.head.replace(/^origin\//, ''),
        base: request.base.replace(/^origin\//, ''),
        title: request.title,
        ...(request.body.trim() ? { body: request.body } : {}),
        ...(request.draft ? { draft: true } : {}),
      });
      void readWorkspace(agent);
      const made = object(said, 'pullRequest');
      return { url: string(made, 'url') ?? '', existed: object(said, 'pullRequest')?.existed === true };
    },
    async discard(agent, path) {
      try {
        await call('POST', agentPath(agent, '/git/revert'), { repository: '.', file: path, ...comparedWith(agent) });
        return true;
      } catch (error) {
        report(error);
        return false;
      } finally {
        await readWorkspace(agent);
      }
    },
    revertPart(agent, path, hunk) {
      const header = world.get().workspaces[agent]?.changes.find((file) => file.path === path)?.hunks?.[hunk]?.header;
      if (header)
        git(agent, 'POST', '/git/revert', {
          repository: '.',
          file: path,
          hunk: { index: hunk, header },
          ...comparedWith(agent),
        });
    },
    async refreshChanges(agent) {
      await readWorkspace(agent);
      const problem = world.get().workspaces[agent]?.changesProblem;
      if (problem) throw new Error(problem);
    },
    showChanges(agent, shown) {
      if (shown.kind === 'all') shownBy.delete(agent);
      else shownBy.set(agent, shown);
      void readWorkspace(agent);
    },
    newTerminal(agent) {
      const have = new Set([
        ...(world.get().workspaces[agent]?.terminals.map((each) => each.id) ?? []),
        ...(opened.get(agent) ?? []),
      ]);
      let next = 1;
      while (have.has(shellName(next))) next += 1;
      const name = shellName(next);
      opened.set(agent, new Set([...(opened.get(agent) ?? []), name]));
      world.set((state) => {
        const workspace = state.workspaces[agent] ?? emptyWorkspace();
        return {
          ...state,
          workspaces: {
            ...state.workspaces,
            [agent]: {
              ...workspace,
              terminals: [
                ...workspace.terminals,
                { id: name, name: shellTitle(name), program: null, port: null, output: '' },
              ],
            },
          },
        };
      });
      return name;
    },
    closeTerminal(agent, terminal) {
      opened.get(agent)?.delete(terminal);
      world.set((state) => {
        const workspace = state.workspaces[agent];
        return workspace
          ? {
              ...state,
              workspaces: {
                ...state.workspaces,
                [agent]: { ...workspace, terminals: workspace.terminals.filter((each) => each.id !== terminal) },
              },
            }
          : state;
      });
      act(() =>
        call('DELETE', agentPath(agent, `/terminals/${encodeURIComponent(terminal)}`)).catch((error) => {
          if (!(error instanceof EngineError && error.code === 'terminal_not_found')) throw error;
        }),
      );
    },
    connectTerminal,
    stopProgram(agent, terminal) {
      const link = connectTerminal(agent, terminal, { cols: 80, rows: 24 });
      window.setTimeout(() => {
        link.send('\x03');
        window.setTimeout(() => link.close(), 200);
      }, 300);
    },
    async terminalWait(agent, session): Promise<TerminalWait | null> {
      const inbox = await call('GET', '/v1/inbox', undefined, machineOfAgent(agent));
      const item = objects(inbox, 'items').find(
        (each) =>
          string(object(each, 'agent'), 'id') === agent && string(object(each, 'terminal'), 'session') === session,
      );
      const status = object(object(item, 'terminal'), 'status');
      if (!status) return null;
      const kind = string(status, 'kind');
      return {
        title: string(status, 'title') ?? null,
        says: string(status, 'msg') ?? null,
        kind: kind === 'permission' || kind === 'question' || kind === 'auth' ? kind : null,
      };
    },
    async ports(agent) {
      const state = string(record(agent), 'state');
      if (state === 'created' || state === 'ended' || state === 'failed') return { ports: [], asleep: true };
      const listed = await call('GET', agentPath(agent, '/ports'));
      return {
        ports: objects(listed, 'ports').map((each) => ({
          port: number(each, 'port') ?? 0,
          ...(string(each, 'process') ? { process: string(each, 'process')! } : {}),
        })),
        asleep: false,
      };
    },
    browser,
    // An agent on another machine has its files there: no editor here opens them, and Finder doesn't show them.
    editorsFor: async (agent) => (machineOfAgent(agent) === 'this' ? ((await shell()?.editor.list()) ?? null) : null),
    async openInEditor(agent, editor, file) {
      const folder = world.get().agents.find((each) => each.id === agent)?.place;
      if (!folder) throw new Error('That agent is gone.');
      const path = file ? `${folder}/${file.path}` : folder;
      const outcome = await shell()?.editor.open(editor, path);
      if (!outcome) throw new Error('No editor is set up here.');
      if ('failed' in outcome)
        throw new Error(
          outcome.failed === 'editor_missing'
            ? 'That editor isn’t installed anymore.'
            : outcome.failed === 'path_missing'
              ? 'That isn’t there anymore.'
              : 'It couldn’t be opened.',
        );
      return `Opened in ${outcome.done.name}`;
    },
    showPath(agent, path) {
      if (machineOfAgent(agent) === 'this') shell()?.showInFolder(path);
    },
    showFolder(agent) {
      const folder = world.get().agents.find((each) => each.id === agent)?.place;
      if (folder && machineOfAgent(agent) === 'this') shell()?.showInFolder(folder);
    },
    // A file opens in this computer's own viewer: the file itself where the agent works here, else a copy its
    // machine's engine sends. A page with no shell around it has no viewer to offer.
    ...(shell()?.files
      ? {
          async viewFile(agent: string, path: string, arriving: (part: number) => void) {
            const app = shell();
            const folder = world.get().agents.find((each) => each.id === agent)?.place;
            if (!app || !folder) throw new Error('That agent is gone.');
            const machine = machineOfAgent(agent);
            const here = machine === 'this';
            const stop = here
              ? null
              : app.files.onArriving((told) => {
                  if (told.machine === machine && told.agent === agent && told.path === path) arriving(told.part);
                });
            try {
              const outcome = await app.files.view({ machine, agent, path: here ? `${folder}/${path}` : path });
              if ('done' in outcome)
                return outcome.done === 'folder' && !here ? 'A copy of it is shown in its folder.' : null;
              if (outcome.failed === 'view_ended') return null;
              throw new Error(errorWords(outcome.failed));
            } finally {
              stop?.();
            }
          },
          endViewing: () => shell()?.files.end(),
        }
      : {}),
    async rename(agent, name) {
      const said = object(await call('PUT', agentPath(agent, '/name'), { name }), 'agent');
      if (!said) return;
      keep(said, recordMachine.get(agent) ?? 'this');
      showAgents();
    },
    async end(agent) {
      open.get(agent)?.stop();
      open.delete(agent);
      await call('DELETE', agentPath(agent));
      return null;
    },
    async runAgain(agent) {
      const state = string(record(agent), 'state');
      if (state === 'created' || state === 'ended' || state === 'failed')
        await call('POST', agentPath(agent, '/start'));
      else await call('POST', agentPath(agent, '/restart'));
      const held = open.get(agent)?.conversation;
      if (held) {
        open.get(agent)?.stop();
        open.delete(agent);
      }
      keepOpen();
    },
    async readLog(agent) {
      const engine = engineOfAgent(agent);
      if (!engine) return;
      const log = engine.conversation(agent);
      if (!(await log.read())) throw new EngineError('engine_unreachable');
      world.set((state) => ({ ...state, conversations: { ...state.conversations, [agent]: conversationOf(log) } }));
    },
    async deleteForGood(agent) {
      await call('POST', agentPath(agent, '/purge'));
      records.delete(agent);
      recordMachine.delete(agent);
      showAgents();
    },
    setWorktreeWay: (agent, patch) => git(agent, 'PATCH', '/worktree', patch),
    updateWorktree: (agent) => git(agent, 'POST', '/worktree/update'),
    landWorktree: (agent) => git(agent, 'POST', '/worktree/merge'),
    files,
    readEarlier: (agent) => void open.get(agent)?.conversation.readEarlier(),
    askContext: (agent) => void open.get(agent)?.conversation.askContext(),
    askMcp: (agent) => void open.get(agent)?.conversation.askMcp(),
    mcpAct: async (agent, server, act) => (await open.get(agent)?.conversation.mcpAct(server, act)) ?? false,
    askAside: async (agent, text) => (await open.get(agent)?.conversation.askAside(text)) ?? null,
    askTasks: (agent) => void open.get(agent)?.conversation.askTasks(),
    stopTask: (agent, id) => open.get(agent)?.conversation.stopTask(id),
    askPanel: async (agent, name) => (await open.get(agent)?.conversation.askPanel(name)) ?? null,
    unqueue: (agent, index, text) => open.get(agent)?.conversation.unqueue(index, text) ?? false,
    takeBack: async (agent, id) => (await open.get(agent)?.conversation.takeBack(id)) ?? false,
    sendNow: (agent, id) => open.get(agent)?.conversation.sendNow(id),
    rewind: async (agent, event, files) => (await open.get(agent)?.conversation.rewind(event, files)) ?? false,
    async fork(agent, event) {
      const machine = machineOfAgent(agent);
      const engine = engineOf(machine);
      if (!engine) throw new EngineError('engine_unreachable');
      const made = await engine.forkAgent(agent, event).catch((error: unknown) => {
        const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
        throw new Error(
          code === 'fork_unavailable' ? 'That point can’t be forked from.' : 'The agent couldn’t be forked.',
        );
      });
      // In the world as a new agent is, before the answer: the page goes to it as soon as it has its id.
      keep(made.agent as unknown as Json, machine);
      showAgents();
      return { agent: made.agent.id, draft: made.draft ?? null };
    },
    async findFiles(agent, typed) {
      if (!typed.trim()) return [];
      const found = await call(
        'GET',
        agentPath(agent, `/files/search?${new URLSearchParams({ q: typed.trim() })}`),
      ).catch(() => null);
      return objects(found, 'matches')
        .slice(0, 8)
        .map((match) => ({
          path: string(match, 'path') ?? '',
          kind: string(match, 'kind') === 'folder' ? 'folder' : 'file',
        }));
    },
    async attach(agent, file) {
      const kept = await call('POST', agentPath(agent, `/attachments?${new URLSearchParams({ name: file.name })}`), {
        raw: file,
      });
      const path = string(kept, 'path');
      if (!path) throw new Error('The file couldn’t be added.');
      return path;
    },
  };
}
