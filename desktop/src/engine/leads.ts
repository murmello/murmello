import type { LeadSource, Leads, StartedBy } from '../model/leads.ts';
import { agentPath, call } from './client.ts';
import { type Json, number, object, string, strings } from './json.ts';

export function leadsOf(record: Json, restart: boolean): Leads | null {
  const said = object(record, 'orchestrator');
  if (!said) return null;
  const expires = number(said, 'expires');
  return {
    most: number(said, 'most') ?? 1,
    since: string(said, 'since') ?? '',
    machines: strings(said, 'machines'),
    expires: expires === undefined ? null : expires * 1000,
    restart,
  };
}

export function startedByOf(record: Json): StartedBy | null {
  const said = object(record, 'startedBy');
  const session = string(said, 'session');
  return session ? { machine: string(said, 'machine') ?? null, session } : null;
}

export function leadSource(heard: (record: Json, restart: boolean) => void): LeadSource {
  const take = (said: unknown): boolean => {
    const restart = (said as Json | null)?.restart === true;
    const record = object(said, 'agent');
    if (record) heard(record, restart);
    return restart;
  };
  return {
    turnOn: async (agent, most) => ({
      restart: take(await call('PUT', agentPath(agent, '/orchestrator'), { most })),
    }),
    async turnOff(agent) {
      take(await call('DELETE', agentPath(agent, '/orchestrator')));
    },
    async stopAll(session, { machine, from }) {
      const said = await call('POST', '/v1/orchestrators/stop', { session, machine: from }, machine);
      return strings(said, 'ended').length;
    },
  };
}
