import { EngineClient, type EngineOptions, EngineError as Refused } from '@murmello/client';
import type { MachineView } from '../../shell/bridge.ts';
import { shell } from '../lib/shell.ts';
import { errorWords } from '../model/words.ts';

export class EngineError extends Error {
  constructor(
    readonly code: string,
    reason: string | null = null,
  ) {
    super(reason ?? errorWords(code));
  }
}

export type EngineSocket = Pick<
  WebSocket,
  'readyState' | 'close' | 'onopen' | 'onmessage' | 'onclose' | 'onerror' | 'binaryType'
> & { send(data: string | ArrayBuffer | Uint8Array<ArrayBuffer>): void };

export interface Reach {
  fetch: NonNullable<EngineOptions['fetch']>;
  WebSocket: (url: string) => EngineSocket;
}

export interface MachineSource {
  list(): Promise<MachineView[]>;
  onChange(listener: (machines: MachineView[]) => void): () => void;
  reach?(machine: string): Reach | null;
}

const clients = new Map<string, EngineClient>();
let source: MachineSource | null = null;

let machines: MachineView[] = [];
const listeners = new Set<(machines: MachineView[]) => void>();
const agentMachine = new Map<string, string>();

export async function followMachines(from: MachineSource | null = shell()?.machines ?? null): Promise<MachineView[]> {
  if (!from) return machines;
  source = from;
  const take = (now: MachineView[]) => {
    machines = now;
    for (const listener of [...listeners]) listener(now);
  };
  from.onChange(take);
  take(await from.list());
  return machines;
}

export function onMachines(listener: (machines: MachineView[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const machinesNow = (): MachineView[] => machines;
export const homeMachine = (): string =>
  machines.some((each) => each.id === 'this')
    ? 'this'
    : (machines.find((each) => each.url && !each.guest)?.id ?? 'this');
export const machineUrl = (machine: string): string | null => machines.find((each) => each.id === machine)?.url ?? null;
export const placeAgent = (agent: string, machine: string) => agentMachine.set(agent, machine);
export const placeOfAgent = (agent: string): string | null => agentMachine.get(agent) ?? null;
export const machineOfAgent = (agent: string): string => agentMachine.get(agent) ?? 'this';

function machineFor(path: string, machine?: string): string {
  if (machine) return machine;
  const agent = /^\/v1\/agents\/([^/?]+)/.exec(path)?.[1];
  return agent ? machineOfAgent(decodeURIComponent(agent)) : homeMachine();
}

export function engineOf(machine: string): EngineClient | null {
  const url = machineUrl(machine);
  if (!url) return null;
  let client = clients.get(url);
  if (!client) {
    client = new EngineClient({ url, ...source?.reach?.(machine) });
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
    if (!(error instanceof Refused)) throw new EngineError('engine_unreachable');
    throw new EngineError(error.code, error.code === 'over_ceiling' ? error.reason : null);
  }
}

export function socket(path: string, machine?: string): EngineSocket | null {
  const on = machineFor(path, machine);
  const url = machineUrl(on);
  if (!url) return null;
  const address = `${url.replace(/^http/, 'ws')}${path}`;
  return source?.reach?.(on)?.WebSocket(address) ?? new WebSocket(address);
}

export const agentPath = (agent: string, rest = '') => `/v1/agents/${encodeURIComponent(agent)}${rest}`;
