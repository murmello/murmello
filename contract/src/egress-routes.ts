import { z } from 'zod';
import { agentPath, agentRouteSchemas } from './agent-routes.ts';
import { egressPolicy, egressQuestion } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');

export const egressAnswers = ['hour', 'always', 'no'] as const;
export const secretProviders = ['anthropic', 'openai', 'gemini', 'other'] as const;

export const egressState = named(
  z.object({
    on: z.boolean().describe('Whether its traffic goes through the engine, from its next start on'),
    allow: z.array(z.string()).describe('What the person lets it reach'),
    secrets: z.array(z.string()).describe('The secrets used for it, by name'),
    own: z
      .array(z.string())
      .describe(
        'What its own program needs, allowed with no asking. The logs and updates coding agents send elsewhere are refused with none, unless `allow` names them',
      ),
    waiting: z.array(egressQuestion).describe('What it waits to be let reach'),
    asked: z
      .array(
        z.object({
          host: z.string(),
          port: z.number().int(),
          allowed: z.boolean().describe('Whether it was let, the last time'),
          times: z.number().int(),
          last: z.string(),
        }),
      )
      .describe('What it asked for since the engine started, the latest first, at most 200'),
  }),
  'EgressState',
  'What an agent may reach, waits to reach and has reached.',
);

export const egressAnswer = named(
  z
    .object({
      id: z.string(),
      answer: z
        .enum(egressAnswers)
        .describe('For an hour; from now on, kept in its `allow`; or not, and not asked again for an hour'),
    })
    .strict(),
  'EgressAnswer',
  'Whether an agent may reach the domain it asks for.',
);

export const secretInput = named(
  z
    .object({
      provider: z.enum(secretProviders),
      value: z.string().min(1).describe('The secret itself; never given back'),
      address: z
        .string()
        .optional()
        .describe('Where it is used: an https:// address, or http:// on this computer. The provider’s own when absent'),
      header: z.string().optional().describe('The header that carries it; the provider’s own when absent'),
      bearer: z
        .boolean()
        .optional()
        .describe('Whether `Bearer ` goes before it; when absent, in `authorization` alone'),
      addressVariable: z
        .string()
        .optional()
        .describe('The variable a program reads its address from; needed with `other`'),
      tokenVariable: z.string().optional().describe('The variable a program reads its key from; needed with `other`'),
    })
    .strict(),
  'SecretInput',
  'A secret the engine keeps and puts on requests itself.',
);

export const secretList = named(
  z.object({
    secrets: z.array(
      z.object({
        name: z.string(),
        provider: z.enum(secretProviders),
        address: z.string().nullable(),
        header: z.string().nullable(),
      }),
    ),
  }),
  'SecretList',
  'The secrets the engine keeps, without their values.',
);

const secretPath = z.object({ name: z.string() }).strict();
const group = 'Egress';

export const egressRoutes: readonly Route[] = [
  route({
    operation: 'readEgress',
    method: 'GET',
    path: '/v1/agents/{id}/egress',
    group,
    summary: 'What an agent may reach, waits to reach and has reached',
    params: agentPath,
    answers: { 200: egressState },
    refusals: [noAgent],
  }),
  route({
    operation: 'setEgress',
    method: 'PUT',
    path: '/v1/agents/{id}/egress',
    group,
    summary: 'Sets what an agent may reach, and the secrets used for it',
    description:
      'Needs `admin`. Domains count from its next request, and what it waits for is refused, to be asked again. Secrets, and holding an agent not held before, count from its next start. Its programs are told of the engine’s proxy through their environment (`HTTPS_PROXY` and its like): one that ignores it is held back only by a sandbox. An entry that can’t be read, or a secret that isn’t kept, is `invalid_request`.',
    params: agentPath,
    body: egressPolicy,
    answers: { 200: egressState },
    refusals: [noAgent, refuse(403, 'over_ceiling', 'It allows more than this machine’s ceiling; `reason` says why')],
  }),
  route({
    operation: 'leaveEgress',
    method: 'DELETE',
    path: '/v1/agents/{id}/egress',
    group,
    summary: 'No longer holds an agent’s traffic, from its next start',
    description: 'Needs `admin`. Until it starts again, what it asks for through the engine is refused.',
    params: agentPath,
    answers: { 204: null },
    refusals: [
      noAgent,
      refuse(403, 'over_ceiling', 'This machine’s ceiling limits what may be reached; `reason` says why'),
    ],
  }),
  route({
    operation: 'answerEgressQuestion',
    method: 'POST',
    path: '/v1/agents/{id}/egress/answer',
    group,
    summary: 'Answers an agent that asks to reach a domain',
    description: 'Needs `answer`. Everything of it that waits for the domain goes on, or is refused.',
    params: agentPath,
    body: egressAnswer,
    answers: { 204: null },
    refusals: [
      noAgent,
      refuse(403, 'over_ceiling', 'The domain is beyond this machine’s ceiling; `reason` says why'),
      refuse(409, 'question_answered', 'It asks nothing of that id now'),
    ],
  }),
  route({
    operation: 'listSecrets',
    method: 'GET',
    path: '/v1/secrets',
    group,
    summary: 'The secrets the engine keeps, without their values',
    description: 'Needs `admin`.',
    answers: { 200: secretList },
    refusals: [],
  }),
  route({
    operation: 'keepSecret',
    method: 'PUT',
    path: '/v1/secrets/{name}',
    group,
    summary: 'Keeps a secret, or replaces it',
    description:
      'Needs `admin`. Kept in a file of the engine’s own that only the person’s account can read. An agent given it gets an address of the engine’s and a token that is good there alone; the engine puts the secret on the request and sends it to `address`, and nowhere else.',
    params: secretPath,
    body: secretInput,
    answers: { 204: null },
    refusals: [],
  }),
  route({
    operation: 'forgetSecret',
    method: 'DELETE',
    path: '/v1/secrets/{name}',
    group,
    summary: 'Forgets a secret, at once for every agent',
    description: 'Needs `admin`.',
    params: secretPath,
    answers: { 204: null },
    refusals: [],
  }),
];
