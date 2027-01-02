import { z } from 'zod';
import { agentPath, agentRouteSchemas } from './agent-routes.ts';
import { sandboxAsks } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');

export const sandboxProfiles = ['standard', 'read-only'] as const;

export const sandboxAvailability = named(
  z.object({
    available: z.boolean(),
    reason: z.string().nullable().describe('Why none can be made here, in words for the person; null when one can'),
  }),
  'SandboxAvailability',
  'Whether this machine lets the engine sandbox a terminal agent.',
);

export const sandboxState = named(
  z.object({
    on: z.boolean().describe('Whether it was made sandboxed'),
    profile: z
      .enum(sandboxProfiles)
      .nullable()
      .describe(
        '`standard`: it writes in its folder. `read-only`: it doesn’t. As its repository’s `.murmello/sandbox.toml` says now, counting from its next start; null for an agent that isn’t a sandboxed terminal agent',
      ),
    problem: z
      .string()
      .nullable()
      .describe('Why that file can’t be read, in words for the person; it doesn’t start until it can'),
    asks: sandboxAsks.nullable().describe('What that file asks for beyond what a sandbox gives; null when nothing'),
    setupDone: z.boolean().describe('Whether `afterWorktree` has run for it'),
  }),
  'SandboxState',
  'The sandbox of an agent.',
);

export const sandboxApproval = named(
  z.object({ mark: z.string().describe('The `mark` of what the person was shown') }).strict(),
  'SandboxApproval',
  'The person’s yes to what a repository asks for its sandboxed agents.',
);

const group = 'Sandbox';

export const sandboxRoutes: readonly Route[] = [
  route({
    operation: 'readSandboxAvailability',
    method: 'GET',
    path: '/v1/sandbox',
    group,
    summary: 'Whether a terminal agent can be sandboxed on this machine, and why not',
    answers: { 200: sandboxAvailability },
    refusals: [],
  }),
  route({
    operation: 'readSandbox',
    method: 'GET',
    path: '/v1/agents/{id}/sandbox',
    group,
    summary: 'An agent’s sandbox, and what its repository asks for it',
    params: agentPath,
    answers: { 200: sandboxState },
    refusals: [noAgent],
  }),
  route({
    operation: 'approveSandbox',
    method: 'POST',
    path: '/v1/agents/{id}/sandbox/approve',
    group,
    summary: 'Gives an agent what its repository asks for',
    description:
      'Needs `admin`. Kept for the repository’s folder and for that exact wording: a later agent there is given it with no asking, and a change to it asks again. The domains count at once, `afterWorktree` from the next start.',
    params: agentPath,
    body: sandboxApproval,
    answers: { 200: sandboxState },
    refusals: [noAgent, refuse(409, 'sandbox_changed', 'The file asks for something else now, or for nothing')],
  }),
];
