import { EngineClient, EngineError as Refused } from '@murmello/client';
import type { MachineView } from '../../shell/bridge.ts';
import { shell } from '../lib/shell.ts';
import { errorWords } from '../model/words.ts';

/**
 * The machines' engines, as the page reaches them: each at a loopback address the shell gives the page (another
 * machine's through a port forwarded over SSH), through `@murmello/client`. The page never holds an engine's token: the
 * shell adds it to every request on the way out, WebSockets included, so each client is made without one.
 */

/** A refusal: the engine's code for it (`{"error": code}`), said in words by `words`. */
export class EngineError extends Error {
  constructor(readonly code: string) {
    super(errorWords(code));
  }
}

/** Each engine's client, by its address: one made again when a machine's address changes. */
const clients = new Map<string, EngineClient>();

let machines: MachineView[] = [];
const listeners = new Set<(machines: MachineView[]) => void>();
/** The machine each agent runs on, as the source last read it: an agent's routes go to that machine's engine. */
const agentMachine = new Map<string, string>();

/** Asks the shell which machines there are, and follows them as they are reached, lost, renamed, added or removed;
 *  once, as the page starts. */
export async function followMachines(): Promise<MachineView[]> {
  const shellNow = shell();
  if (!shellNow) return machines;
  const take = (now: MachineView[]) => {
    machines = now;
    for (const listener of [...listeners]) listener(now);
  };
  shellNow.machines.onChange(take);
  take(await shellNow.machines.list());
  return machines;
}

/** Each change of the machines. Returns the call that stops listening. */
export function onMachines(listener: (machines: MachineView[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const machinesNow = (): MachineView[] => machines;
/** A machine's engine's address, or null while it isn't reached. */
export const machineUrl = (machine: string): string | null => machines.find((each) => each.id === machine)?.url ?? null;
/** Notes the machine an agent runs on. */
export const placeAgent = (agent: string, machine: string) => agentMachine.set(agent, machine);
export const machineOfAgent = (agent: string): string => agentMachine.get(agent) ?? 'this';

/** The machine a request goes to: the one named, else the agent's whose route it is, else this one. */
function machineFor(path: string, machine?: string): string {
  if (machine) return machine;
  const agent = /^\/v1\/agents\/([^/?]+)/.exec(path)?.[1];
  return agent ? machineOfAgent(decodeURIComponent(agent)) : 'this';
}

/** A machine's engine's client, or null while it isn't reached. */
export function engineOf(machine: string): EngineClient | null {
  const url = machineUrl(machine);
  if (!url) return null;
  let client = clients.get(url);
  if (!client) {
    client = new EngineClient({ url });
    clients.set(url, client);
  }
  return client;
}

/** The engine of the machine an agent runs on. */
export const engineOfAgent = (agent: string): EngineClient | null => engineOf(machineOfAgent(agent));

/** A request to the engine: its answer's JSON (null for 204), or an `EngineError` with its code. */
export async function call(
  method: string,
  path: string,
  body?: unknown | { raw: Blob | Uint8Array },
  machine?: string,
): Promise<unknown> {
  const engine = engineOf(machineFor(path, machine));
  if (!engine) throw new EngineError('engine_unreachable');
  const raw = body && typeof body === 'object' && 'raw' in body ? (body as { raw: Blob | Uint8Array }).raw : undefined;
  try {
    return await engine.call(method, path, raw ?? body);
  } catch (error) {
    throw new EngineError(error instanceof Refused ? error.code : 'engine_unreachable');
  }
}

/** A WebSocket to one of an engine's routes: the machine's named, else the agent's whose route it is. */
export function socket(path: string, machine?: string): WebSocket | null {
  const url = machineUrl(machineFor(path, machine));
  return url ? new WebSocket(`${url.replace(/^http/, 'ws')}${path}`) : null;
}

/** An agent's routes. */
export const agentPath = (agent: string, rest = '') => `/v1/agents/${encodeURIComponent(agent)}${rest}`;
