import { z } from 'zod';
import { agentAnswer, agentPath, agentRouteSchemas } from './agent-routes.ts';
import { agentId, agentStates } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');
const notLinked = refuse(404, 'not_linked', 'It isn’t linked to that agent, or has ended');

const linkedAgent = named(
  z.object({ id: agentId, name: z.string(), state: z.enum(agentStates) }),
  'LinkedAgent',
  'An agent another is linked to.',
);

export const linkAgentsRequest = named(
  z.object({ agents: z.array(agentId).max(20).describe('Every agent it may read; none when empty') }).strict(),
  'LinkAgentsRequest',
  'The agents whose changes an agent may read.',
);

export const linkedAgents = named(
  z.object({ linked: z.array(linkedAgent) }),
  'LinkedAgents',
  'The agents an agent is linked to.',
);

export const linkedStatus = named(
  z.object({
    agent: linkedAgent,
    repositories: z.array(
      z.object({
        repository: z.string(),
        branch: z.string().nullable(),
        base: z.string().nullable().describe('What its changes are counted from'),
        files: z.number().int(),
        additions: z.number().int(),
        deletions: z.number().int(),
        uncommitted: z.boolean().describe('Whether some of them aren’t committed'),
      }),
    ),
  }),
  'LinkedStatus',
  'Where a linked agent is: its state, and how much it changed in each repository.',
);

export const linkedDiff = named(
  z.object({
    agent: linkedAgent,
    repository: z.string(),
    diff: z.string().describe('All it changed from its base, what isn’t committed included, as a unified diff'),
    truncated: z.boolean().describe('Whether some of it was left out for its length'),
  }),
  'LinkedDiff',
  'What a linked agent changed in a repository.',
);

const linkedPath = agentPath.extend({ other: agentId });
const group = 'Linked agents';

export const linkRoutes: readonly Route[] = [
  route({
    operation: 'linkAgents',
    method: 'PUT',
    path: '/v1/agents/{id}/linked',
    group,
    summary: 'Sets the agents whose changes an agent may read',
    description:
      'Needs `start`. The agent may then read where each one is and what it changed, and nothing else of it: not its conversation, its terminal or its files, and it can’t write to it, send to it or answer for it. It counts at once and one way only, and ends when the link is taken away, when either agent is removed, or when the reader ends. An agent linked to itself or to the Workspace agent is `invalid_request`. A program in a terminal reads them by running the engine’s own `linked` command, in its sandbox too; one that is in no sandbox and had no link when it started is restarted first.',
    params: agentPath,
    body: linkAgentsRequest,
    answers: { 200: agentAnswer },
    refusals: [noAgent],
  }),
  route({
    operation: 'listLinkedAgents',
    method: 'GET',
    path: '/v1/agents/{id}/linked',
    group,
    summary: 'The agents an agent may read',
    description: 'Needs `peer`: asked by the agent’s own driver, as the two below are.',
    params: agentPath,
    answers: { 200: linkedAgents },
    refusals: [noAgent],
  }),
  route({
    operation: 'readLinkedAgent',
    method: 'GET',
    path: '/v1/agents/{id}/linked/{other}',
    group,
    summary: 'Where a linked agent is',
    params: linkedPath,
    answers: { 200: linkedStatus },
    refusals: [noAgent, notLinked],
  }),
  route({
    operation: 'readLinkedDiff',
    method: 'GET',
    path: '/v1/agents/{id}/linked/{other}/diff',
    group,
    summary: 'What a linked agent changed',
    params: linkedPath,
    query: z
      .object({
        repository: z.string().optional().describe('One that `readLinkedAgent` names; needed when there are several'),
      })
      .strict(),
    answers: { 200: linkedDiff },
    refusals: [
      noAgent,
      notLinked,
      refuse(404, 'repository_not_found', 'It has none of that name, or several and none was named'),
    ],
  }),
];
