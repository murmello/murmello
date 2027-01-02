import type { Agent, EndedAgent, World } from './types.ts';

export interface Leads {
  most: number;
  since: string;
  machines: string[];
  expires: number | null;
  restart: boolean;
}

export interface StartedBy {
  machine: string | null;
  session: string;
}

export interface StopAt {
  machine: string;
  from: string | null;
}

export interface LeadSource {
  turnOn(agent: string, most: number): Promise<{ restart: boolean }>;
  turnOff(agent: string): Promise<void>;
  stopAll(session: string, at: StopAt): Promise<number>;
}

export const MOST_CHOICES = [1, 2, 4, 8, 16, 32];
export const MOST_AT_FIRST = 8;

export const canLead = (agent: Agent): boolean => !!agent.command && agent.sandboxed === true;

const isBy = (each: Agent | EndedAgent, lead: Agent): boolean =>
  each.startedBy?.session === lead.id && (each.startedBy.machine === null) === (each.machine === lead.machine);

export const startedLive = (world: World, lead: Agent): Agent[] => world.agents.filter((each) => isBy(each, lead));
export const startedEnded = (world: World, lead: Agent): EndedAgent[] => world.ended.filter((each) => isBy(each, lead));

export function stopsAt(lead: Agent, started: Agent[]): StopAt[] {
  const at: StopAt[] = [{ machine: lead.machine, from: null }];
  for (const { machine, startedBy } of started) {
    const from = startedBy?.machine ?? null;
    if (!at.some((each) => each.machine === machine && each.from === from)) at.push({ machine, from });
  }
  return at;
}

export const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
