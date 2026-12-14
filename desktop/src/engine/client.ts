import { EngineClient, EngineError as Refused } from '@murmello/client';
import type { MachineView } from '../../shell/bridge.ts';
import { shell } from '../lib/shell.ts';
import { errorWords } from '../model/words.ts';

export class EngineError extends Error {
  constructor(readonly code: string) {
    super(errorWords(code));
  }
}

const clients = new Map<string, EngineClient>();

let machines: MachineView[] = [];
const listeners = new Set<(machines: MachineView[]) => void>();
const agentMachine = new Map<string, string>();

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

export function onMachines(listener: (machines: MachineView[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const machinesNow = (): MachineView[] => machines;
export const machineUrl = (machine: string): string | null => machines.find((each) => each.id === machine)?.url ?? null;
export const placeAgent = (agent: string, machine: string) => agentMachine.set(agent, machine);
export const machineOfAgent = (agent: string): string => agentMachine.get(agent) ?? 'this';

function machineFor(path: string, machine?: string): string {
  if (machine) return machine;
  const agent = /^\/v1\/agents\/([^/?]+)/.exec(path)?.[1];
  return agent ? machineOfAgent(decodeURIComponent(agent)) : 'this';
}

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

export const engineOfAgent = (agent: string): EngineClient | null => engineOf(machineOfAgent(agent));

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

export function socket(path: string, machine?: string): WebSocket | null {
  const url = machineUrl(machineFor(path, machine));
  return url ? new WebSocket(`${url.replace(/^http/, 'ws')}${path}`) : null;
}

export const agentPath = (agent: string, rest = '') => `/v1/agents/${encodeURIComponent(agent)}${rest}`;
