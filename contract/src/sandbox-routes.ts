import { z } from 'zod';
import { agentPath, agentRouteSchemas, fullPath } from './agent-routes.ts';
import { sandboxAsks, sandboxProfiles } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');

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
        '`standard`: it writes in its folder. `read-only`: it doesn’t. As its repository’s `.murmello/sandbox.toml` says now, counting from its next start, unless it was made `read-only`, which it stays; null for an agent that isn’t a sandboxed terminal agent',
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

export const folderSandbox = named(
  z.object({
    file: z.boolean().describe('Whether the folder has a `.murmello/sandbox.toml`'),
    profile: z
      .enum(sandboxProfiles)
      .nullable()
      .describe(
        'The profile that file names, which a terminal agent made there without `sandbox` is sandboxed on; null when it names none, and then it isn’t sandboxed',
      ),
    problem: z
      .string()
      .nullable()
      .describe('Why a sandboxed agent wouldn’t start there, in words for the person; null when nothing is known to'),
    asks: sandboxAsks.nullable().describe('What that file asks for beyond what a sandbox gives; null when nothing'),
  }),
  'FolderSandbox',
  'What a folder sets for the terminal agents made in it.',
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
    operation: 'readFolderSandbox',
    method: 'GET',
    path: '/v1/folders/sandbox',
    group,
    summary: 'What a folder’s `.murmello/sandbox.toml` sets, before an agent is made there',
    description: 'Needs `start`, as making an agent does.',
    query: z.object({ path: fullPath.describe('The folder, on this machine') }).strict(),
    answers: { 200: folderSandbox },
    refusals: [refuse(404, 'folder_not_found', 'The folder isn’t there')],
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
    refusals: [
      noAgent,
      refuse(403, 'over_ceiling', 'It asks for more than this machine’s ceiling; `reason` says why'),
      refuse(409, 'sandbox_changed', 'The file asks for something else now, or for nothing'),
    ],
  }),
];
