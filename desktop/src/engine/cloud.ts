import type { CeilingState } from '@murmello/client';
import { EngineError } from '@murmello/client';
import type { Joined, Limits, Tunnel } from '../model/cloud.ts';
import { CloudProblem } from '../model/cloud.ts';
import { engineOf } from './client.ts';
import { type Json, object, string } from './json.ts';

const PATH = '/v1/tunnel';
const states: readonly Joined['state'][] = ['connecting', 'connected', 'held', 'removed', 'replaced'];

async function ask(method: string, body?: unknown): Promise<unknown> {
  const engine = engineOf('this');
  if (!engine) throw new CloudProblem('engine_unreachable', null);
  try {
    return await engine.call(method, PATH, body);
  } catch (error) {
    throw error instanceof EngineError
      ? new CloudProblem(error.code, error.reason)
      : new CloudProblem('engine_unreachable', null);
  }
}

function tunnelOf(said: unknown): Tunnel {
  const joined = object(said, 'joined');
  const state = states.find((each) => each === string(joined, 'state'));
  return {
    held: (said as Json | null)?.held === true,
    joined: joined
      ? {
          name: string(joined, 'name') ?? '',
          url: string(joined, 'url') ?? '',
          account: string(joined, 'account') ?? null,
          state: state ?? 'connecting',
          problem: string(joined, 'problem') ?? null,
        }
      : null,
  };
}

export const readTunnel = async (): Promise<Tunnel> => tunnelOf(await ask('GET'));
export const joinTunnel = async (token: string, name: string): Promise<Tunnel> =>
  tunnelOf(await ask('POST', { token, ...(name ? { name } : {}) }));
export const holdTunnel = async (held: boolean): Promise<Tunnel> => tunnelOf(await ask('PUT', { held }));
export const leaveTunnel = async (): Promise<{ told: boolean }> => ({
  told: ((await ask('DELETE')) as Json | null)?.told === true,
});

export const limitsOf = ({ ceiling, organization, left, problem }: CeilingState): Limits | null =>
  ceiling || problem ? { ceiling, organization, left, problem } : null;

export const readLimits = async (): Promise<Limits | null> => {
  const engine = engineOf('this');
  return engine ? limitsOf(await engine.ceiling()) : null;
};
export const liftLimits = async (): Promise<Limits | null> => {
  const engine = engineOf('this');
  return engine ? limitsOf(await engine.clearCeiling()) : null;
};
