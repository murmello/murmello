import { z } from 'zod';
import { agentCommand, agentPath, agentRouteSchemas, messageText } from './agent-routes.ts';
import { agentId, agentRecord, machineId, mostOrchestrated, orchestratedByDefault } from './agents.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });

const most = z.number().int().min(1).max(mostOrchestrated);

export const orchestratorRequest = named(
  z
    .object({
      most: most
        .optional()
        .describe(
          `How many agents it started may run at once, over all machines; ${orchestratedByDefault} when absent`,
        ),
    })
    .strict(),
  'OrchestratorRequest',
  'Makes an agent an orchestrator.',
);

export const orchestratorAnswer = named(
  z.object({
    agent: agentRecord,
    restart: z
      .boolean()
      .describe('Whether its program runs already, and gets the tools only once it is stopped and started again'),
  }),
  'OrchestratorAnswer',
  'An agent whose switch was set.',
);

const signed = z
  .object({ body: z.string().max(8192), key: z.string(), signature: z.string() })
  .strict()
  .describe('A statement as it was signed');

export const orchestratorGrant = named(
  z
    .object({
      grants: z
        .array(signed)
        .min(1)
        .max(4)
        .describe('The signers from the root on, and last the statement for this agent’s `orchestrator.key`'),
    })
    .strict(),
  'OrchestratorGrant',
  'What lets an orchestrator reach other machines, signed on the person’s device.',
);

export const stopOrchestratedRequest = named(
  z
    .object({
      machine: machineId
        .optional()
        .describe('The machine the orchestrator runs on, as `startedBy.machine` says; absent or null for this one')
        .nullable(),
      session: agentId.describe('The orchestrator, as `startedBy.session` says'),
    })
    .strict(),
  'StopOrchestratedRequest',
  'Names an orchestrator.',
);

export const stopOrchestratedAnswer = named(
  z.object({ ended: z.array(agentId).describe('The agents it ended') }),
  'StopOrchestratedAnswer',
  'What was stopped.',
);

const asked = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list') }).strict(),
  z.object({ op: z.literal('inbox') }).strict(),
  z
    .object({ op: z.literal('read'), agent: agentId, lines: z.number().int().min(1).max(500).nullable().optional() })
    .strict(),
  z
    .object({
      op: z.literal('start'),
      folder: z.string().min(1).max(4096),
      text: messageText.nullable().optional(),
      name: z.string().nullable().optional(),
      command: agentCommand.nullable().optional(),
      worktree: z.boolean().optional(),
    })
    .strict(),
  z.object({ op: z.literal('send'), agent: agentId, text: messageText }).strict(),
  z
    .object({
      op: z.literal('wait'),
      agent: agentId,
      until: z.enum(['idle', 'waiting', 'ended']).optional(),
      seconds: z.number().int().min(0).max(25).optional(),
    })
    .strict(),
]);

export const orchestrateRequest = named(
  z
    .object({
      from: z
        .object({ name: z.string(), machine: z.string(), readOnly: z.boolean() })
        .strict()
        .describe('What the orchestrator and its machine are called, and whether its own sandbox is read-only'),
      ask: asked,
    })
    .strict(),
  'OrchestrateRequest',
  'What one engine asks another, or itself, for an orchestrator.',
);

export const orchestrateAnswer = named(
  z
    .object({
      machine: z
        .object({ id: machineId.nullable(), name: z.string() })
        .describe('This machine; the id is null when it hasn’t joined a workspace'),
    })
    .loose(),
  'OrchestrateAnswer',
  'The machine, and beside it what was asked for.',
);

const notFound = refuse(404, 'agent_not_found', 'No agent on this machine has that id');
const notTheirs = refuse(403, 'forbidden', 'It is someone else’s, or the caller may not start agents');
const group = 'Orchestrator';

export const orchestratorRoutes: readonly Route[] = [
  route({
    operation: 'makeOrchestrator',
    method: 'PUT',
    path: '/v1/agents/{id}/orchestrator',
    group,
    summary: 'Make an agent an orchestrator',
    description:
      'Off for every agent until the person puts it on. Its program then gets tools that list, read, start, message and wait for agents on this machine, and on others once `grantOrchestrator` gave it a grant. None of them answers a question, an approval or a request for a domain, stops an agent, or changes one. What it starts is always in a sandbox no wider than its own, and only where the person ran an agent before. It acts as whoever started it: what it starts is theirs, and of what others started here it finds only what they share (`shareAgent`), as far as they share it. Only whoever started it puts this on, or someone at the machine. Asked again, it makes a new key and the grant is gone. Needs `start`.',
    params: agentPath,
    body: orchestratorRequest,
    answers: { 200: orchestratorAnswer },
    refusals: [
      notFound,
      notTheirs,
      refuse(
        409,
        'orchestrator_needs_sandbox',
        'Only an agent whose whole program runs in a sandbox: one made with `command` and `sandbox`',
      ),
    ],
  }),
  route({
    operation: 'unmakeOrchestrator',
    method: 'DELETE',
    path: '/v1/agents/{id}/orchestrator',
    group,
    summary: 'Make an agent an orchestrator no more',
    description: 'At once, on every machine it reached from here. What it started goes on. Needs `start`.',
    params: agentPath,
    answers: { 200: orchestratorAnswer },
    refusals: [notFound, notTheirs],
  }),
  route({
    operation: 'grantOrchestrator',
    method: 'PUT',
    path: '/v1/agents/{id}/orchestrator/grant',
    group,
    summary: 'Let an orchestrator reach other machines',
    description:
      'The statement names the key, this machine, the agent, the person, the machines it reaches, how many agents may run and when it is over. It takes the place of the one before, and `most` becomes the one it names. The engine keeps the key; the agent never has it. Needs `start`.',
    params: agentPath,
    body: orchestratorGrant,
    answers: { 200: orchestratorAnswer },
    refusals: [
      notFound,
      notTheirs,
      refuse(409, 'not_an_orchestrator', 'It isn’t one'),
      refuse(409, 'not_joined', 'This machine hasn’t joined a workspace'),
      refuse(
        409,
        'grant_invalid',
        'Not signed as this machine trusts, or not for this agent, its key and this machine',
      ),
      refuse(409, 'grant_expired', 'It is over'),
      refuse(409, 'grant_revoked', 'It was taken back'),
    ],
  }),
  route({
    operation: 'stopOrchestrated',
    method: 'POST',
    path: '/v1/orchestrators/stop',
    group,
    summary: 'End every agent that an orchestrator started here',
    description:
      'Ends them on this machine, and refuses that orchestrator here from then on, until the person puts its switch on again or signs a new grant. One that runs on this machine is an orchestrator no more. For what it started on other machines, ask those. Needs `start`.',
    body: stopOrchestratedRequest,
    answers: { 200: stopOrchestratedAnswer },
    refusals: [refuse(403, 'forbidden', 'It started nothing of the caller’s here, or the caller may not start agents')],
  }),
  route({
    operation: 'orchestrate',
    method: 'POST',
    path: '/v1/orchestrate',
    group,
    summary: 'What an orchestrator asks of this machine',
    description:
      'The only route an orchestrator’s grant reaches, and no other caller may ask it. An app has no use for it. A refusal says why in `reason`.',
    body: orchestrateRequest,
    answers: { 200: orchestrateAnswer, 201: orchestrateAnswer, 202: orchestrateAnswer },
    refusals: [
      refuse(403, 'orchestrator_stopped', 'The person stopped this orchestrator here'),
      refuse(403, 'remote_level', 'This machine’s level for other computers doesn’t include it'),
      refuse(403, 'agent_less_confined', 'The agent may do more than the orchestrator: it is read, never messaged'),
      refuse(403, 'agent_only_read', 'The person may look at that agent here, and do no more'),
      refuse(403, 'folder_not_used', 'The person ran no agent in that folder here'),
      refuse(403, 'command_not_known', 'Neither a coding agent by its bare name nor a command the person ran there'),
      refuse(404, 'agent_not_found', 'No agent on this machine has that id'),
      refuse(404, 'folder_not_found', 'No folder at that path'),
      refuse(409, 'agent_waiting', 'It waits for the person’s answer'),
      refuse(409, 'agent_busy', 'It is in a turn'),
      refuse(409, 'agent_silent', 'Its program hasn’t said that it is ready for a message'),
      refuse(409, 'agent_is_itself', 'It is the orchestrator itself'),
      refuse(409, 'agent_ended', 'It has ended'),
      refuse(409, 'agent_unavailable', 'Its program can’t be reached'),
      refuse(409, 'orchestrator_full', 'As many as the person allows run already'),
      refuse(409, 'orchestrator_too_often', 'It started too many within the hour'),
      refuse(409, 'start_failed', 'The agent was made and its program didn’t start'),
    ],
  }),
];
