import { z } from 'zod';
import { agentAnswer, agentPath, agentRouteSchemas, repositoryRequest } from './agent-routes.ts';
import { agentRecord, repositoryAccess, repositoryMount } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');
const notAWorkspace = refuse(409, 'not_a_workspace', 'It wasn’t made with `repositories`');
const checkout: Refusal[] = [
  refuse(404, 'repository_not_found', 'The folder isn’t there, or nothing says which repository it is'),
  refuse(409, 'not_a_repository', 'The folder is in no repository with a commit, or in another agent’s workspace'),
  refuse(409, 'repository_name_taken', 'The workspace holds something of that name'),
  refuse(409, 'repository_failed', 'It couldn’t be cloned or checked out'),
];

export const repositoryMounted = named(
  z.object({ mount: repositoryMount, agent: agentRecord }),
  'RepositoryMounted',
  'The repository as it is in the workspace now, and the agent.',
);

export const repositoryAnswer = named(
  z
    .object({
      id: z.string(),
      answer: z.enum(['yes', 'no']).describe('With `no` it isn’t asked again for an hour'),
      access: z.enum(repositoryAccess).optional().describe('What it is given; what it asked for when absent'),
      folder: z
        .string()
        .optional()
        .describe('The repository it is given, by a folder on this machine; the one the question names when absent'),
    })
    .strict(),
  'RepositoryAnswer',
  'Whether an agent is given the repository it asks for.',
);

const repositorySetFields = {
  repositories: z
    .array(
      z
        .object({
          folder: z.string().optional().describe('On this machine; never in a shared set'),
          origin: z.string().optional().describe('The address of its `origin`'),
          access: z.enum(repositoryAccess),
        })
        .strict(),
    )
    .min(1)
    .max(20),
};
export const repositorySet = named(
  z.object(repositorySetFields).strict(),
  'RepositorySet',
  'Repositories a session starts from together, each by its folder, its address, or both.',
);
export const repositorySets = named(
  z.object({
    sets: z.array(
      z.object({
        name: z.string(),
        shared: z.boolean().describe('Whether it comes from the repository’s `.murmello/repo-sets.toml`'),
        ...repositorySetFields,
      }),
    ),
    problem: z.string().nullable().describe('Why the repository’s file can’t be used; null when it can, or has none'),
  }),
  'RepositorySets',
  'The person’s own sets, and those the team keeps in a repository.',
);

const setPath = z
  .object({
    name: z
      .string()
      .min(1)
      .max(60)
      .refine((name) => !name.includes('/')),
  })
  .strict();
const repositorySetsQuery = z
  .object({ folder: z.string().optional().describe('The repository whose shared sets are read too') })
  .strict();
const shareRequest = named(
  z.object({ folder: z.string().describe('The repository the set is written in') }).strict(),
  'ShareRepositorySetRequest',
  'Where a set is shared.',
);
const shared = named(
  z.object({ file: z.string().describe('The file written. Committing it shares it') }),
  'RepositorySetShared',
  'The file that holds the shared set.',
);
const noSet = refuse(404, 'set_not_found', 'The person has no set of that name');
const noFolder = refuse(404, 'folder_not_found', 'The folder isn’t there');
const group = 'Repositories';

export const repositoryRoutes: readonly Route[] = [
  route({
    operation: 'addRepository',
    method: 'POST',
    path: '/v1/agents/{id}/mounts',
    group,
    summary: 'Adds a repository to an agent’s workspace while it runs',
    description:
      'Needs `start`. The agent goes on as it is: the repository appears in its workspace whole. One it has read only is given to write when `access` is `rw`; one it has already is answered as it is.',
    params: agentPath,
    body: repositoryRequest,
    answers: { 201: repositoryMounted },
    refusals: [
      noAgent,
      notAWorkspace,
      refuse(403, 'over_ceiling', 'It has to be cloned from beyond this machine’s ceiling; `reason` says why'),
      ...checkout,
    ],
  }),
  route({
    operation: 'removeRepository',
    method: 'DELETE',
    path: '/v1/agents/{id}/mounts/{name}',
    group,
    summary: 'Takes a repository out of an agent’s workspace',
    description: 'Needs `start`. Its commits stay on their branch in the person’s repository. The last one stays.',
    params: agentPath.extend({ name: z.string() }),
    answers: { 200: agentAnswer },
    refusals: [
      noAgent,
      notAWorkspace,
      refuse(404, 'repository_not_found', 'The workspace has none of that name'),
      refuse(409, 'git_uncommitted', 'It holds changes that aren’t committed'),
      refuse(409, 'repository_failed', 'Its commits couldn’t be brought over'),
    ],
  }),
  route({
    operation: 'answerRepositoryQuestion',
    method: 'POST',
    path: '/v1/agents/{id}/repositories/answer',
    group,
    summary: 'Answers an agent that asks for a repository',
    description:
      'Needs `answer`, and `start` to name another folder or give more than was asked. Nothing of the repository is in the agent’s reach before a `yes`; then it appears in the workspace with no restart. After a refusal that isn’t `question_answered` the question stays.',
    params: agentPath,
    body: repositoryAnswer,
    answers: { 200: agentAnswer },
    refusals: [
      noAgent,
      notAWorkspace,
      refuse(409, 'question_answered', 'It asks nothing of that id now'),
      refuse(403, 'forbidden', 'The caller may not choose the folder or widen the access'),
      ...checkout,
    ],
  }),
  route({
    operation: 'listRepositorySets',
    method: 'GET',
    path: '/v1/repository-sets',
    group,
    summary: 'The sets of repositories a session can start from',
    description: 'Needs `start`.',
    query: repositorySetsQuery,
    answers: { 200: repositorySets },
    refusals: [noFolder],
  }),
  route({
    operation: 'keepRepositorySet',
    method: 'PUT',
    path: '/v1/repository-sets/{name}',
    group,
    summary: 'Keeps a set of the person’s own, or replaces it',
    description: 'Needs `start`. A folder given alone is kept with its `origin`, when it has one.',
    params: setPath,
    body: repositorySet,
    answers: { 204: null },
    refusals: [],
  }),
  route({
    operation: 'forgetRepositorySet',
    method: 'DELETE',
    path: '/v1/repository-sets/{name}',
    group,
    summary: 'Forgets a set of the person’s own',
    description: 'Needs `start`.',
    params: setPath,
    answers: { 204: null },
    refusals: [noSet],
  }),
  route({
    operation: 'shareRepositorySet',
    method: 'POST',
    path: '/v1/repository-sets/{name}/share',
    group,
    summary: 'Writes a set into a repository’s `.murmello/repo-sets.toml`, for the team',
    description:
      'Needs `start`. Only addresses are written, never a folder of this machine. Nothing is committed: the person does that.',
    params: setPath,
    body: shareRequest,
    answers: { 200: shared },
    refusals: [
      noSet,
      noFolder,
      refuse(409, 'set_without_origin', 'One of its repositories has no `origin`'),
      refuse(409, 'not_a_repository', 'The folder is in no repository'),
      refuse(409, 'set_not_shared', 'The file couldn’t be read or written'),
    ],
  }),
];
