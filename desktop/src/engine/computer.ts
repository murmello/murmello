import type {
  ComputerAccess,
  ComputerLive,
  ComputerNow,
  ComputerSource,
  ComputerStep,
  ComputerWatcher,
} from '../model/computer.ts';
import { agentPath, call, EngineError, type EngineSocket, socket } from './client.ts';
import { type Json, number, object, objects, string } from './json.ts';

const AGAIN = 1200;
const NO_LONGER_ALLOWED = 4403;
const STATES: readonly string[] = ['working', 'asking', 'paused', 'stopped', 'resting'] satisfies ComputerNow[];

export const computerNow = (word: string | undefined): ComputerNow | null =>
  word && STATES.includes(word) ? (word as ComputerNow) : null;

const when = (text: string | undefined) => (text ? Date.parse(text) : 0);

function accessOf(read: unknown): ComputerAccess {
  const said = read as Json | null;
  if (!said || typeof said.on !== 'boolean') throw new EngineError('invalid_request');
  const permissions = object(said, 'permissions');
  return {
    on: said.on,
    available: said.available === true,
    permissions: permissions
      ? { accessibility: permissions.accessibility === true, screen: permissions.screen === true }
      : null,
    apps: objects(said, 'apps').map((app) => ({
      id: string(app, 'id') ?? '',
      name: string(app, 'name') ?? string(app, 'id') ?? '',
      until: string(app, 'until') ? when(string(app, 'until')) : null,
    })),
    agents: objects(said, 'agents').map((agent) => ({
      id: string(agent, 'id') ?? '',
      on: agent.on === true,
      able: agent.able === true,
      linked: agent.linked === true,
    })),
  };
}

function liveOf(said: Json): ComputerLive {
  const window = object(said, 'window');
  const pointer = object(said, 'pointer');
  const asking = object(said, 'asking');
  return {
    on: said.on === true,
    allowed: said.allowed === true,
    available: said.available === true,
    linked: said.linked === true,
    running: said.running === true,
    state: computerNow(string(said, 'state')),
    window: window
      ? {
          app: string(window, 'app') ?? '',
          title: string(window, 'title') ?? '',
          width: number(window, 'width') || 1,
          height: number(window, 'height') || 1,
          radius: number(window, 'radius') ?? 0,
        }
      : null,
    pointer: pointer ? { x: number(pointer, 'x') ?? 0, y: number(pointer, 'y') ?? 0 } : null,
    asking: asking ? { id: number(asking, 'id') ?? 0, app: string(asking, 'app') ?? '' } : null,
  };
}

const stepOf = (said: Json): ComputerStep => ({
  n: number(said, 'n') ?? 0,
  at: when(string(said, 'at')),
  app: string(said, 'app') ?? '',
  kind: string(said, 'kind') ?? '',
  what: string(said, 'what') ?? '',
  value: string(said, 'value') ?? null,
});

function watch(agent: string, watcher: ComputerWatcher): () => void {
  let open: EngineSocket | null = null;
  let soon: number | undefined;
  let over = false;
  const connect = () => {
    const link = socket(agentPath(agent, '/computer'));
    if (!link) {
      soon = window.setTimeout(connect, AGAIN);
      return;
    }
    open = link;
    let first = true;
    link.binaryType = 'blob';
    link.onmessage = ({ data }) => {
      if (over) return;
      if (typeof data !== 'string') {
        watcher.picture(data instanceof Blob ? data : new Blob([data as ArrayBuffer]));
        return;
      }
      const said = JSON.parse(data) as Json;
      if (said.type === 'state') watcher.live(liveOf(said));
      else if (said.type === 'steps') {
        watcher.steps(objects(said, 'steps').map(stepOf), first);
        first = false;
      } else if (said.type === 'pointer')
        watcher.pointer(number(said, 'x') ?? 0, number(said, 'y') ?? 0, said.press === true);
    };
    link.onclose = ({ code }) => {
      if (over) return;
      watcher.lost();
      if (code !== NO_LONGER_ALLOWED) soon = window.setTimeout(connect, AGAIN);
    };
  };
  connect();
  return () => {
    over = true;
    window.clearTimeout(soon);
    open?.close();
  };
}

export function computerSource(): ComputerSource {
  return {
    read: async (machine) => accessOf(await call('GET', '/v1/computer', undefined, machine)),
    allow: async (machine, on) => accessOf(await call('PUT', '/v1/computer', { on }, machine)),
    permit: async (machine, permission) =>
      accessOf(await call('POST', '/v1/computer/permissions', { permission }, machine)),
    forget: async (machine, app) => {
      await call('DELETE', `/v1/computer/apps/${encodeURIComponent(app)}`, undefined, machine);
    },
    allowAgent: async (agent, on) => {
      await call('PUT', agentPath(agent, '/computer'), { on });
    },
    act: async (agent, act) => {
      await call('POST', agentPath(agent, `/computer/${act}`));
    },
    answer: async (agent, id, answer) => {
      await call('POST', agentPath(agent, '/computer/answer'), { id, answer });
    },
    watch,
  };
}
