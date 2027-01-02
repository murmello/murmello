import type { CeilingState } from '@murmello/client';
import type {
  AskedDomain,
  Confinement,
  Egress,
  FolderSandbox,
  RepositoryAsks,
  SandboxSource,
} from '../model/sandbox.ts';
import { agentPath, call, EngineError } from './client.ts';
import { limitsOf } from './cloud.ts';
import { type Json, number, object, objects, string, strings } from './json.ts';

const MISSING = ['not_found', 'route_not_found'];

const when = (text: string | undefined): number | null => {
  const at = Date.parse(text ?? '');
  return Number.isNaN(at) ? null : at;
};

const askedOf = (said: Json): AskedDomain => ({
  host: string(said, 'host') ?? '',
  port: number(said, 'port') ?? 443,
  allowed: said.allowed === true,
  times: number(said, 'times') ?? 1,
  last: when(string(said, 'last')),
});

const egressOf = (said: unknown): Egress => ({
  on: (said as Json | null)?.on === true,
  allow: strings(said, 'allow'),
  own: strings(said, 'own'),
  secrets: strings(said, 'secrets'),
  asked: objects(said, 'asked').map(askedOf),
});

function asksOf(said: Json | undefined): RepositoryAsks | null {
  const mark = string(said, 'mark');
  if (!said || !mark) return null;
  return {
    file: string(said, 'file') ?? '',
    mark,
    allow: strings(said, 'allow'),
    afterWorktree: string(said, 'afterWorktree') ?? null,
    approved: said.approved === true,
  };
}

function profileOf(said: unknown): Confinement['profile'] {
  const profile = string(said, 'profile');
  return profile === 'standard' || profile === 'read-only' ? profile : null;
}

const folderOf = (said: unknown): FolderSandbox => ({
  file: (said as Json | null)?.file === true,
  profile: profileOf(said),
  problem: string(said, 'problem') ?? null,
  asks: asksOf(object(said, 'asks')),
});

function confinementOf(said: unknown): Confinement {
  return {
    on: (said as Json | null)?.on === true,
    profile: profileOf(said),
    problem: string(said, 'problem') ?? null,
    asks: asksOf(object(said, 'asks')),
  };
}

export const readConfinement = async (agent: string): Promise<Confinement> =>
  confinementOf(await call('GET', agentPath(agent, '/sandbox')));

const readEgress = async (agent: string): Promise<Egress> => egressOf(await call('GET', agentPath(agent, '/egress')));

export function sandboxSource(
  act: (work: () => Promise<unknown>) => void,
  heard: (agent: string, confinement: Confinement) => void,
  putOff: (agent: string, mark: string) => void,
): SandboxSource {
  return {
    folder: async (path, machine) =>
      folderOf(await call('GET', `/v1/folders/sandbox?${new URLSearchParams({ path })}`, undefined, machine)),
    async unavailable(machine) {
      const said = await call('GET', '/v1/sandbox', undefined, machine);
      return (said as Json | null)?.available === true
        ? null
        : (string(said, 'reason') ?? 'This machine can’t make a sandbox.');
    },
    async limits(machine) {
      try {
        return limitsOf((await call('GET', '/v1/ceiling', undefined, machine)) as CeilingState);
      } catch (error) {
        if (error instanceof EngineError && MISSING.includes(error.code)) return null;
        throw error;
      }
    },
    async read(agent) {
      const [egress, confinement] = await Promise.all([readEgress(agent), readConfinement(agent)]);
      heard(agent, confinement);
      return { egress, confinement };
    },
    answer: (agent, id, answer) => act(() => call('POST', agentPath(agent, '/egress/answer'), { id, answer })),
    async disallow(agent, domain) {
      const { allow, secrets } = await readEgress(agent);
      await call('PUT', agentPath(agent, '/egress'), { allow: allow.filter((each) => each !== domain), secrets });
    },
    async approve(agent, mark) {
      heard(agent, confinementOf(await call('POST', agentPath(agent, '/sandbox/approve'), { mark })));
    },
    putOff,
    async link(agent, reads) {
      await call('PUT', agentPath(agent, '/linked'), { agents: reads });
    },
  };
}
