import type { Conversation, EngineEvents } from '@murmello/client';
import type { MachineView } from '../../shell/bridge.ts';
import { isShell, onOneLine } from '../lib/command.ts';
import { type Happened, notifyHappened } from '../lib/notify.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { AGENT_TERMINAL } from '../model/agent-terminal.ts';
import { changesView } from '../model/changes-view.ts';
import type { AgentFiles } from '../model/files.ts';
import { listing, preview, searchResult } from '../model/files-model.ts';
import { WORKSPACE_PROFILE } from '../model/profiles.ts';
import { type RepositoryHeld, shownOf } from '../model/repositories.ts';
import type { Confinement, RepositoryAsks } from '../model/sandbox.ts';
import { noteSent } from '../model/sent.ts';
import type { BranchOutcome, Source, TerminalLink, TerminalWait, WorktreeOutcome } from '../model/source.ts';
import { createStore } from '../model/store.ts';
import type {
  Agent,
  AgentStatus,
  Branch,
  ChangesShown,
  EndedAgent,
  GitWorktree,
  HeldTask,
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
import { agentsShown, noteFinished, noticeKey, rememberFolder, setNoticeAside, ui } from '../model/ui.ts';
import type { BrowserSource } from '../model/web.ts';
import { errorWords } from '../model/words.ts';
import { changesOf } from './changes.ts';
import { conversationOf } from './chat.ts';
import {
  agentPath,
  call,
  EngineError,
  engineOf,
  engineOfAgent,
  homeMachine,
  machineOfAgent,
  machinesNow,
  machineUrl,
  onMachines,
  placeAgent,
  socket,
} from './client.ts';
import { computerNow, computerSource } from './computer.ts';
import { countsSource } from './counts.ts';
import { type Json, number, object, objects, string, strings } from './json.ts';
import { leadSource, leadsOf, startedByOf } from './leads.ts';
import { profileSource } from './profiles.ts';
import { heldOf, mountsOf, repositorySource, repositoryWaitsOf } from './repositories.ts';
import { readConfinement, sandboxSource } from './sandbox.ts';

const PAGE = 200;
const OPEN_AT_MOST = 8;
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

const DAY = 86_400_000;

const ms = (iso: string | undefined): number | null => {
  const at = Date.parse(iso ?? '');
  return Number.isNaN(at) ? null : at;
};

const shellNumber = (name: string) => (name === 'shell' ? 1 : Number(name.slice(6)) || 1);
const shellName = (number: number) => (number === 1 ? 'shell' : `shell-${number}`);
const shellTitle = (name: string) => (name === 'shell' ? 'Shell' : `Shell ${shellNumber(name)}`);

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
  return {
    branch: string(json, 'branch') ?? '',
    base: string(json, 'base') ?? '',
    ahead: number(json, 'ahead') ?? 0,
    behind: number(json, 'behind') ?? 0,
    changed: number(json, 'changed') ?? 0,
    conflicts: strings(json, 'conflicts'),
    method: string(json, 'method') === 'squash' ? 'squash' : 'merge',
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
  const records = new Map<string, Json>();
  const recordMachine = new Map<string, string>();
  const versions = new Map<string, string>();
  const persons = new Map<string, string>();
  const keptDays = new Map<string, number>();
  const open = new Map<string, { conversation: Conversation; stop: () => void }>();
  const bases = new Map<string, string>();
  const shownBy = new Map<string, ChangesShown>();
  const opened = new Map<string, Set<string>>();
  const repositoryAt = new Map<string, { path: string; byHand: boolean }>();
  const at = (agent: string) => repositoryAt.get(agent)?.path ?? '.';
  const repositoryAsks = new Map<string, RepositoryAsks>();
  const toRestart = new Set<string>();

  const says = (error: unknown) =>
    error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.';
  const report = (error: unknown) => toast(says(error));
  const act = (work: () => Promise<unknown>) => {
    void work().catch(report);
  };

  function agentOf(record: Json): Agent {
    const id = string(record, 'id') ?? '';
    const held = open.get(id)?.conversation;
    const state = string(record, 'state') ?? 'idle';
    const waitingTerminals = objects(record, 'waitingTerminals').map((each) => ({
      session: string(each, 'session') ?? 'shell',
      since: ms(string(each, 'since')),
    }));
    const waitingEgress = objects(record, 'waitingEgress').map((each) => ({
      id: string(each, 'id') ?? '',
      host: string(each, 'host') ?? '',
      port: number(each, 'port') ?? 443,
      since: ms(string(each, 'since')),
    }));
    const asks = state === 'ended' ? undefined : repositoryAsks.get(id);
    const waitingSandbox = asks && !ui.get().setAside.includes(noticeKey(id, asks.mark)) ? asks : null;
    const waitingRepositories = repositoryWaitsOf(record);
    const mounts = mountsOf(record);
    const heldTask = heldTaskOf(record);
    const inApp = object(record, 'computer');
    const inAppNow = computerNow(string(inApp, 'state'));
    const machine = recordMachine.get(id) ?? 'this';
    const guest = machinesNow().some((view) => view.id === machine && view.guest);
    const asksOwner = waitingEgress.length || waitingRepositories.length || waitingSandbox;
    const status: AgentStatus =
      state === 'waiting-user' ||
      waitingTerminals.length ||
      (asksOwner && !guest) ||
      held?.openApproval ||
      inAppNow === 'asking'
        ? 'needs-you'
        : state === 'running' || state === 'starting' || held?.working
          ? 'working'
          : record.turnFailed === true
            ? 'failed'
            : 'idle';
    const worktree = object(record, 'worktree');
    const runtimeType = string(object(record, 'runtime'), 'type') ?? 'claude-code';
    const runtime = world.get().runtimes.find((each) => each.type === runtimeType);
    const workspace = world.get().workspaces[id];
    const branch = string(worktree, 'branch') ?? workspace?.branches.find((each) => !each.remote)?.name ?? '';
    const profile = string(record, 'profile');
    const stackedOn = string(record, 'stackedOn');
    const owner = string(record, 'owner');
    const most = number(object(record, 'branching'), 'most');
    const from = object(record, 'branchedFrom');
    const source = string(from, 'agent');
    const sourceOwner = string(from, 'owner');
    const reads = strings(record, 'reads');
    const leads = leadsOf(record, toRestart.has(id));
    const startedBy = startedByOf(record);
    const command = strings(record, 'command');
    const doing = string(object(record, 'activity'), 'step');
    const changedAt = ms(string(record, 'updatedAt'));
    return {
      id,
      name: string(record, 'name') ?? id,
      machine,
      ...(guest ? { guest } : {}),
      ...(owner ? { owner } : {}),
      ...(owner && owner === persons.get(machine) ? { mine: true } : {}),
      ...(most ? { branching: { most } } : {}),
      ...(source
        ? {
            branchedFrom: {
              agent: source,
              ...(sourceOwner ? { owner: sourceOwner } : {}),
              ...(from?.over === true ? { over: true } : {}),
            },
          }
        : {}),
      status,
      ...(state === 'starting' ? { starting: true } : {}),
      ...(status === 'failed' ? { failure: string(record, 'reason') ?? '' } : {}),
      ...(doing ? { doing } : {}),
      ...(changedAt === null ? {} : { changedAt }),
      sandboxed: record.sandbox === true,
      folder: string(record, 'folder') ?? '',
      place: string(object(record, 'workspace'), 'path') ?? string(worktree, 'path') ?? string(record, 'folder') ?? '',
      branch,
      base: bases.get(id) ?? workspace?.base ?? '',
      waitingTerminals,
      waitingEgress,
      ...(waitingRepositories.length ? { waitingRepositories } : {}),
      ...(mounts.length ? { mounts } : {}),
      ...(waitingSandbox ? { waitingSandbox } : {}),
      ...(heldTask ? { heldTask } : {}),
      worktree: !!worktree,
      ...(stackedOn ? { stackedOn } : {}),
      ...(reads.length ? { reads } : {}),
      ...(leads ? { leads } : {}),
      ...(startedBy ? { startedBy } : {}),
      runtime: runtimeType,
      model: (held?.models.find((each) => each.id === held.model)?.name ?? held?.model) || '',
      mode: held?.mode ?? runtime?.defaultMode ?? '',
      notices: objects(record, 'notices').map((notice) => ({
        code: string(notice, 'code') ?? '',
        path: string(notice, 'path') ?? '',
        at: ms(string(notice, 'at')) ?? 0,
      })),
      ...(profile ? { profile } : {}),
      ...(command.length ? { command } : {}),
      ...(inAppNow ? { computer: { app: string(inApp, 'app') ?? '', state: inAppNow } } : {}),
    };
  }

  function heldTaskOf(record: Json): HeldTask | undefined {
    const held = object(record, 'heldMessage');
    if (!held || held.sending === true) return undefined;
    return {
      text: string(held, 'text') ?? '',
      asks: string(held, 'asks') ?? null,
      unsent: string(held, 'unsent') ?? null,
    };
  }

  function endedOf(record: Json): EndedAgent {
    const heldTask = heldTaskOf(record);
    const id = string(record, 'id') ?? '';
    const endedAt = ms(string(record, 'endedAt')) ?? ms(string(record, 'updatedAt'));
    const unlanded = string(record, 'unlanded');
    const holds = unlanded === 'changes' || unlanded === 'commits' ? unlanded : null;
    const days = keptDays.get(recordMachine.get(id) ?? 'this');
    const command = strings(record, 'command');
    const startedBy = startedByOf(record);
    return {
      id,
      name: string(record, 'name') ?? id,
      machine: recordMachine.get(id) ?? 'this',
      ...(startedBy ? { startedBy } : {}),
      folder: string(record, 'folder') ?? '',
      endedAt,
      worktree: !!object(record, 'worktree'),
      holds,
      removedAt: holds || !days || endedAt === null ? null : endedAt + days * DAY,
      ...(command.length ? { command } : {}),
      ...(heldTask?.unsent ? { heldTask } : {}),
    };
  }

  function noteConfinement(agent: string, { asks }: Confinement) {
    const now = asks && !asks.approved ? asks : null;
    if ((repositoryAsks.get(agent)?.mark ?? null) === (now?.mark ?? null)) return;
    if (now) repositoryAsks.set(agent, now);
    else repositoryAsks.delete(agent);
    showAgents();
  }
  function lookAtSandbox(agent: string) {
    const record = records.get(agent);
    if (record?.sandbox !== true || !strings(record, 'command').length || string(record, 'state') === 'ended') return;
    void readConfinement(agent).then(
      (now) => noteConfinement(agent, now),
      () => {},
    );
  }

  const onWorkspace = (record: Json | undefined) => string(record, 'profile') === WORKSPACE_PROFILE;

  function showAgents() {
    const sorted = [...records.values()].sort((a, b) =>
      (string(b, 'createdAt') ?? '').localeCompare(string(a, 'createdAt') ?? ''),
    );
    const side = sorted.find(
      (record) =>
        onWorkspace(record) &&
        string(record, 'state') !== 'ended' &&
        recordMachine.get(string(record, 'id') ?? '') === homeMachine(),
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

  const runtimesOf = (listed: unknown) =>
    objects(listed, 'runtimes')
      .filter((each) => string(each, 'surface') !== 'terminal')
      .map(runtimeOf);

  let watching: number | undefined;
  const MODEL_LOOKS = 20;
  let modelLooks = 0;
  function watchRuntimes(runtimes: Runtime[]) {
    window.clearTimeout(watching);
    const unsaid = runtimes.some((each) => each.installed && each.usable && !each.models.length);
    if (!unsaid) modelLooks = 0;
    if (runtimes.some((each) => each.update?.checking) || (unsaid && modelLooks++ < MODEL_LOOKS))
      watching = window.setTimeout(readRuntimes, 2000);
  }
  async function readRuntimes() {
    const runtimes = runtimesOf(await call('GET', '/v1/runtimes', undefined, homeMachine()).catch(() => null));
    if (!runtimes.length) return;
    world.set((state) => ({ ...state, runtimes }));
    watchRuntimes(runtimes);
  }

  async function readAll(machine: string) {
    const guest = machinesNow().some((view) => view.id === machine && view.guest);
    try {
      const [engine, runtimes, agents] = await Promise.all([
        call('GET', '/v1/engine', undefined, machine),
        guest ? null : call('GET', '/v1/runtimes', undefined, machine),
        call('GET', '/v1/agents', undefined, machine),
      ]);
      forget(machine);
      for (const record of objects(agents, 'agents')) {
        keep(record, machine);
        lookAtSandbox(string(record, 'id') ?? '');
      }
      versions.set(machine, string(engine, 'version') ?? '');
      const person = string(object(engine, 'caller'), 'person');
      if (person) persons.set(machine, person);
      else persons.delete(machine);
      const days = number(engine, 'endedKeptDays');
      if (days) keptDays.set(machine, days);
      else keptDays.delete(machine);
      if (machine === homeMachine()) {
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
      for (const agent of shownAgents()) if (!world.get().workspaces[agent]) void readWorkspace(agent);
    } catch (error) {
      if (machine === homeMachine())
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

  function forget(machine: string) {
    for (const [id, on] of recordMachine)
      if (on === machine) {
        records.delete(id);
        recordMachine.delete(id);
      }
  }

  const links = new Map<string, { url: string; events: EngineEvents }>();

  function onEvent(machine: string, event: Json) {
    if (event.type === 'agent') {
      const record = object(event, 'agent');
      const id = string(record, 'id');
      if (!record || !id) return;
      const before = records.get(id);
      const was = string(before, 'state');
      keep(record, machine);
      if (before && heldTaskOf(record)?.unsent === 'ended' && !heldTaskOf(before)?.unsent)
        toast(`${string(record, 'name') ?? id} ended, so your task wasn’t sent. It’s kept in Archived.`, 8000);
      const now = string(record, 'state');
      if (was !== now) lookAtSandbox(id);
      if (now === 'ended') toRestart.delete(id);
      if ((was === 'running' || was === 'waiting-user') && now === 'idle' && shownAgents().includes(id))
        void readWorkspace(id);
      showAgents();
    } else if (event.type === 'agent.turn.ended' || event.type === 'agent.waiting' || event.type === 'agent.failed') {
      const id = string(object(event, 'agent'), 'id') ?? '';
      if (onWorkspace(records.get(id))) return;
      if (event.type === 'agent.turn.ended' && event.failed !== true) noteFinished([id]);
      else notifyHappened(event as Happened);
    } else if (event.type === 'agent.removed') {
      const id = string(event, 'id');
      if (id) {
        records.delete(id);
        recordMachine.delete(id);
        repositoryAt.delete(id);
        repositoryAsks.delete(id);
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

  const followed = () => machinesNow().filter((view) => view.guest !== 'view');

  function showMachines(views: MachineView[] = followed()) {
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
        guest: view.guest !== undefined,
        unshared: view.unshared === true,
        team: view.team ?? null,
        note: view.note ?? null,
      })),
    }));
  }

  let home = homeMachine();
  function machinesChanged(views: MachineView[]) {
    for (const view of views) {
      const held = links.get(view.id);
      if (view.url && held?.url !== view.url) followEvents(view.id, view.url);
      if (!view.url && held) {
        unfollow(view.id);
        if (view.kind === 'cloud') forget(view.id);
        showAgents();
      }
    }
    for (const machine of [...links.keys()])
      if (!views.some((view) => view.id === machine)) {
        unfollow(machine);
        forget(machine);
        showAgents();
      }
    const before = home;
    home = homeMachine();
    if (home !== before && links.has(home)) void readAll(home);
    const here = views.find((view) => view.id === home);
    world.set((state) => ({
      ...state,
      engine: { ...state.engine, reached: !!here?.url, problem: here?.problem ?? null },
    }));
    showMachines(views);
  }
  onMachines(() => machinesChanged(followed()));
  machinesChanged(followed());

  function shownAgents(): string[] {
    return agentsShown(ui.get());
  }

  const commandOf = (agent: string) => strings(records.get(agent), 'command');
  const inTerminal = (agent: string) => commandOf(agent).length > 0;

  function conversationFor(agent: string): Conversation {
    const held = open.get(agent);
    if (held) return held.conversation;
    const engine = engineOfAgent(agent);
    if (!engine) throw new EngineError('engine_unreachable');
    const conversation = engine.conversation(agent);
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

  function keepOpen() {
    const shown = shownAgents();
    const waiting = world
      .get()
      .agents.filter((agent) => agent.status === 'needs-you')
      .map((agent) => agent.id);
    const wanted = [...new Set([...shown, ...waiting])]
      .filter((id) => records.has(id) && string(records.get(id), 'state') !== 'ended' && !inTerminal(id))
      .filter((id) => machineUrl(machineOfAgent(id)))
      .slice(0, OPEN_AT_MOST);
    for (const id of wanted) conversationFor(id);
    for (const [id, held] of open) {
      if (!wanted.includes(id)) {
        held.stop();
        open.delete(id);
      }
    }
  }

  const reading = new Map<string, Promise<void>>();
  const readAgain = new Set<string>();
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

  const tried = (asked: Promise<unknown>): Promise<{ said: unknown } | { code: string }> =>
    asked.then(
      (said) => ({ said }),
      (error: unknown) => ({ code: error instanceof EngineError ? error.code : 'engine_unreachable' }),
    );

  function lookIn(agent: string, path: string, byHand: boolean) {
    const before = repositoryAt.get(agent)?.path;
    repositoryAt.set(agent, { path, byHand });
    if (before === path) return;
    bases.delete(agent);
    shownBy.delete(agent);
    world.set((state) => {
      const { terminals, held } = state.workspaces[agent] ?? emptyWorkspace();
      const workspace = { ...emptyWorkspace(), terminals, ...(held ? { held } : {}), at: path };
      return { ...state, workspaces: { ...state.workspaces, [agent]: workspace } };
    });
  }

  async function readHeld(agent: string): Promise<RepositoryHeld[] | null> {
    if (!object(records.get(agent), 'workspace')) return null;
    const said = await tried(call('GET', agentPath(agent, '/repositories')));
    if (!('said' in said)) return world.get().workspaces[agent]?.held ?? null;
    const held = heldOf(said.said);
    const was = repositoryAt.get(agent);
    const byHand = was?.byHand === true && held.some((each) => each.path === was.path);
    const path = shownOf(held, was?.path, byHand);
    if (path) lookIn(agent, path, byHand);
    else repositoryAt.delete(agent);
    return held;
  }

  async function readOnce(agent: string) {
    const held = await readHeld(agent);
    const reads = at(agent);
    lookAtSandbox(agent);
    const base = bases.get(agent);
    const shown = shownBy.get(agent) ?? { kind: 'all' as const };
    const query = new URLSearchParams({
      repository: at(agent),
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
      tried(call('GET', agentPath(agent, `/git/branches?${new URLSearchParams({ repository: at(agent) })}`))),
      tried(call('GET', agentPath(agent, '/terminals'))),
      records.get(agent)?.worktree ? tried(call('GET', agentPath(agent, '/worktree'))) : null,
    ]);
    if (at(agent) !== reads) {
      readAgain.add(agent);
      return;
    }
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
      if (refused === 'git_commit_not_found' && shownBy.delete(agent)) readAgain.add(agent);
      if (refused === 'git_branch_not_found' && bases.delete(agent)) readAgain.add(agent);
    }

    const mine = opened.get(agent) ?? new Set<string>();
    let shells: string[];
    if ('said' in terminals) {
      shells = objects(terminals.said, 'terminals')
        .map((each) => string(each, 'name') ?? 'shell')
        .filter((name) => name !== AGENT_TERMINAL);
      for (const name of shells) mine.delete(name);
    } else shells = was?.terminals.map((each) => each.id) ?? [];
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
      ...(held ? { held, at: reads } : {}),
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
  let whitespaceHidden = changesView.get().hideWhitespace;
  changesView.subscribe(() => {
    const hidden = changesView.get().hideWhitespace;
    if (hidden === whitespaceHidden) return;
    whitespaceHidden = hidden;
    for (const agent of shownAgents()) void readWorkspace(agent);
  });

  const comparedWith = (agent: string) => {
    const base = bases.get(agent) ?? world.get().workspaces[agent]?.base;
    return base ? { base } : {};
  };

  const git = (agent: string, method: string, path: string, body?: unknown) =>
    act(async () => {
      try {
        await call(method, agentPath(agent, path), body);
      } finally {
        await readWorkspace(agent);
      }
    });

  const toldGit = async <T>(
    agent: string,
    method: string,
    path: string,
    body: unknown,
    told: (said: Json | null) => T,
  ): Promise<T | 'refused'> => {
    try {
      return told((await call(method, agentPath(agent, path), body)) as Json | null);
    } catch (error) {
      report(error);
      return 'refused';
    } finally {
      await readWorkspace(agent);
    }
  };

  const branchGit = (agent: string, method: string, path: string, body?: unknown): Promise<BranchOutcome> =>
    toldGit(agent, method, path, body, (said) => (said?.changed === false ? 'nothing' : 'done'));

  const worktreeGit = (agent: string, path: string): Promise<WorktreeOutcome> =>
    toldGit(agent, 'POST', path, undefined, (said) => {
      const outcome = string(object(said ?? {}, 'worktree'), 'outcome');
      if (outcome === 'conflicts') return 'conflicts';
      return outcome === 'current' || outcome === 'nothing' ? 'nothing' : 'done';
    });

  const lower = (value: string | undefined) => (value ?? '').toLowerCase();
  const pullRequestState = (json: Json): PullRequestInfo['state'] => {
    const state = lower(string(json, 'state'));
    return state === 'merged' ? 'merged' : state === 'closed' ? 'closed' : 'open';
  };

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

  const time = (json: Json, key: string): string | null => {
    const said = string(json, key);
    return said && !said.startsWith('0001-') ? said : null;
  };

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

  const remoteGit = (agent: string, op: 'fetch' | 'pull' | 'push', done: string) =>
    act(async () => {
      try {
        await call('POST', agentPath(agent, `/git/${op}`), { repository: at(agent) });
        toast(done);
      } finally {
        await readWorkspace(agent);
      }
    });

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

  function typeInto(agent: string, text: string, { submit = true, whenReady = false } = {}): void {
    call('POST', agentPath(agent, `/terminals/${AGENT_TERMINAL}/input`), {
      text,
      submit,
      ...(whenReady ? { whenReady: true } : {}),
    }).catch((error: unknown) => toast(error instanceof Error ? error.message : 'It couldn’t be typed in.'));
  }

  const ENGINE_RESTARTING = 1012;
  const CONNECTION_LOST = new Set([1001, 1006, ENGINE_RESTARTING]);

  function connectTerminal(agent: string, terminal: string, size: { cols: number; rows: number }): TerminalLink {
    const opens = new Set<() => void>();
    const outputs = new Set<(bytes: Uint8Array) => void>();
    const closes = new Set<(why: string, lost: boolean) => void>();
    const query = new URLSearchParams({ cols: String(size.cols), rows: String(size.rows) });
    const link = socket(agentPath(agent, `/terminals/${encodeURIComponent(terminal)}?${query}`));
    const encoder = new TextEncoder();
    let ended = false;
    const end = (why: string, lost: boolean) => {
      if (ended) return;
      ended = true;
      for (const listener of [...closes]) listener(why, lost);
    };
    if (!link) queueMicrotask(() => end('Murmello can’t reach its engine.', true));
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
          if (said.type === 'exit') end('The shell ended.', false);
          else if (said.type === 'refused') end('The shell couldn’t open.', false);
        } catch {}
      };
      link.onclose = (event) =>
        end(
          event.code === ENGINE_RESTARTING ? 'The engine is restarting.' : 'The shell closed.',
          CONNECTION_LOST.has(event.code),
        );
      link.onopen = () => {
        opened.set(agent, new Set([...(opened.get(agent) ?? []), terminal]));
        for (const listener of [...opens]) listener();
      };
    }
    return {
      send: (text) => {
        if (link?.readyState === WebSocket.OPEN) link.send(encoder.encode(text));
      },
      resize: (cols, rows) => {
        if (link?.readyState === WebSocket.OPEN) link.send(JSON.stringify({ type: 'resize', cols, rows }));
      },
      onOpen: (listener) => {
        opens.add(listener);
        return () => opens.delete(listener);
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

  const browser: BrowserSource = {
    elsewhere: (agent) => {
      const machine = machineOfAgent(agent);
      if (machine === 'this') return null;
      return world.get().machines.find((each) => each.id === machine)?.name ?? 'another machine';
    },
    partition: async (agent) => {
      const machine = machineOfAgent(agent);
      if (machine === 'this') return 'persist:agent-web';
      const partition = await shell()?.web.preview(machine, agent, records.get(agent)?.sandbox === true);
      if (!partition) throw new Error('That machine is gone.');
      return partition;
    },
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
    async programs(names, machine) {
      try {
        const asked = new URLSearchParams({ names: names.join(',') });
        const said = await call('GET', `/v1/programs?${asked}`, undefined, machine);
        return { missing: strings(said, 'missing'), environment: string(said, 'environment') ?? null };
      } catch {
        return null;
      }
    },
    profiles: profileSource(),
    computer: computerSource(),
    repositories: repositorySource((agent, path) => {
      lookIn(agent, path, true);
      void readWorkspace(agent);
    }),
    counts: countsSource,
    sandbox: sandboxSource(act, noteConfinement, (agent, mark) => {
      setNoticeAside(agent, mark);
      showAgents();
    }),
    leads: leadSource((record, restart) => {
      const id = string(record, 'id') ?? '';
      if (restart) toRestart.add(id);
      else toRestart.delete(id);
      keep(record, recordMachine.get(id) ?? homeMachine());
      showAgents();
    }),
    async openWorkspaceAgent(command) {
      const said = await call('POST', '/v1/workspace-agent', { command }, homeMachine());
      const agent = object(said, 'agent');
      if (!agent || !string(agent, 'id')) throw new EngineError('invalid_request');
      keep(agent, homeMachine());
      showAgents();
    },
    async createAgent(spec) {
      const worktree =
        spec.worktree === false
          ? false
          : {
              ...(spec.stackedOn ? {} : { base: spec.worktree.base }),
              ...(spec.worktree.branch ? { branch: spec.worktree.branch } : {}),
              finish: spec.worktree.finish,
              ...(spec.worktree.method ? { method: spec.worktree.method } : {}),
            };
      const machine = spec.machine ?? homeMachine();
      const made = await call(
        'POST',
        '/v1/agents',
        {
          runtime: spec.runtime,
          ...(spec.stackedOn ? { stackedOn: spec.stackedOn } : { folder: spec.folder }),
          ...(spec.name ? { name: spec.name } : spec.title ? { title: spec.title } : {}),
          ...(spec.mode ? { mode: spec.mode } : {}),
          ...(spec.stackedOn && !worktree ? {} : { worktree }),
          ...(spec.repositories ? { repositories: spec.repositories } : {}),
          ...(spec.sandbox === undefined ? {} : { sandbox: spec.sandbox }),
          ...(spec.model && (spec.model.model || spec.model.effort) ? { model: spec.model } : {}),
          ...(spec.profile ? { profile: spec.profile } : {}),
          ...(spec.command ? { command: spec.command } : {}),
        },
        machine,
      );
      const agent = object(made, 'agent');
      const id = string(agent, 'id');
      if (!agent || !id) throw new EngineError('invalid_request');
      keep(agent, machine);
      if (!spec.forgetFolder) rememberFolder(machine, spec.folder);
      if (spec.command) {
        const started = object(await call('POST', agentPath(id, '/start')), 'agent');
        if (started) keep(started, machine);
        if (spec.task.trim()) typeInto(id, spec.task.trim(), { whenReady: true });
        showAgents();
        return id;
      }
      showAgents();
      const conversation = conversationFor(id);
      if (spec.task.trim()) conversation.send(spec.task.trim());
      return id;
    },
    send: (agent, text) => {
      if (isShell(commandOf(agent))) typeInto(agent, onOneLine(text), { submit: false });
      else if (inTerminal(agent)) typeInto(agent, text);
      else conversationFor(agent).send(text);
      noteSent(agent);
    },
    async setRuntimeUpdate(runtime, auto) {
      await call('PUT', `/v1/runtimes/${encodeURIComponent(runtime)}/update`, { auto }, homeMachine());
      await readRuntimes();
    },
    async checkRuntimeUpdate(runtime) {
      await call('POST', `/v1/runtimes/${encodeURIComponent(runtime)}/update`, undefined, homeMachine());
      await readRuntimes();
    },
    answer(agent, ask, answer) {
      if (inTerminal(agent)) return;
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
      if (inTerminal(agent)) return;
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
    stop: (agent) => {
      if (!inTerminal(agent)) conversationFor(agent).cancel();
    },
    setAgent(agent, patch) {
      if (inTerminal(agent)) return;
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
      branchGit(agent, 'POST', '/git/switch', { repository: at(agent), branch: branch.replace(/^origin\//, '') }),
    createBranch: (agent, name, from) =>
      branchGit(agent, 'POST', '/git/branches', { repository: at(agent), name, from: from.replace(/^origin\//, '') }),
    renameBranch: (agent, branch, name) =>
      branchGit(agent, 'PATCH', '/git/branches', { repository: at(agent), branch, name }),
    deleteBranch: (agent, branch) =>
      branchGit(agent, 'DELETE', `/git/branches?${new URLSearchParams({ repository: at(agent), branch })}`),
    mergeBranch: (agent, from) =>
      branchGit(agent, 'POST', '/git/merge', { repository: at(agent), from: from.replace(/^origin\//, '') }),
    rebaseOnto: (agent, onto) =>
      branchGit(agent, 'POST', '/git/rebase', { repository: at(agent), onto: onto.replace(/^origin\//, '') }),
    commit: (agent, message) => git(agent, 'POST', '/git/commit', { repository: at(agent), message }),
    fetchGit: (agent) => remoteGit(agent, 'fetch', 'Fetched'),
    pullGit: (agent) => remoteGit(agent, 'pull', 'Pulled'),
    pushGit: (agent) => remoteGit(agent, 'push', 'Pushed'),
    worktrees: (agent) =>
      worktreesOf(call('GET', agentPath(agent, `/git/worktrees?${new URLSearchParams({ repository: at(agent) })}`))),
    addWorktree: (agent, branch, from) =>
      worktreesOf(
        call('POST', agentPath(agent, '/git/worktrees'), {
          repository: at(agent),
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
      const asked = new URLSearchParams({ repository: at(agent), path, ...how });
      return worktreesOf(call('DELETE', agentPath(agent, `/git/worktrees?${asked}`)), true);
    },
    worktreeSize: async (agent, path) => {
      try {
        const asked = new URLSearchParams({ repository: at(agent), path });
        const said = (await call('GET', agentPath(agent, `/git/worktrees/size?${asked}`))) as Json;
        return number(said, 'bytes') ?? null;
      } catch {
        return null;
      }
    },
    pullRequest: async (agent, which) => {
      try {
        const asked = new URLSearchParams({ repository: at(agent), ...(which ? { number: String(which) } : {}) });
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
        repository: at(agent),
        method,
        number: which,
      });
      void readWorkspace(agent);
      return pullRequestShown(said);
    },
    undraftPullRequest: async (agent, which) =>
      pullRequestShown(
        await call('POST', agentPath(agent, '/git/pull-request/undraft'), { repository: at(agent), number: which }),
      ),
    pullRequestsReady: async (agent) => {
      const said = await call(
        'GET',
        agentPath(agent, `/git/pull-request?${new URLSearchParams({ repository: at(agent) })}`),
      ).catch(() => null);
      const state = string(said, 'pullRequests');
      return state === 'ready' || state === 'missing' || state === 'signed-out' ? state : null;
    },
    openPullRequest: async (agent, request) => {
      const said = await call('POST', agentPath(agent, '/git/pull-request'), {
        repository: at(agent),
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
        await call('POST', agentPath(agent, '/git/revert'), {
          repository: at(agent),
          file: path,
          ...comparedWith(agent),
        });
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
          repository: at(agent),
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
    async branchShared(agent) {
      const made = object(await call('POST', agentPath(agent, '/branches'), {}), 'agent');
      const id = string(made, 'id');
      if (!made || !id) throw new EngineError('invalid_request');
      keep(made, recordMachine.get(agent) ?? 'this');
      showAgents();
      return id;
    },
    async end(agent) {
      open.get(agent)?.stop();
      open.delete(agent);
      await call('DELETE', agentPath(agent));
      return null;
    },
    async runAgain(agent) {
      await call('POST', agentPath(agent, '/start'));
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
    updateWorktree: (agent) => worktreeGit(agent, '/worktree/update'),
    landWorktree: (agent) => worktreeGit(agent, '/worktree/merge'),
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
