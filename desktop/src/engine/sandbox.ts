import type { AskedDomain, Confinement, Egress, RepositoryAsks, SandboxSource } from '../model/sandbox.ts';
import { agentPath, call } from './client.ts';
import { type Json, number, object, objects, string, strings } from './json.ts';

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

function confinementOf(said: unknown): Confinement {
  const profile = string(said, 'profile');
  return {
    on: (said as Json | null)?.on === true,
    profile: profile === 'standard' || profile === 'read-only' ? profile : null,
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
  };
}
