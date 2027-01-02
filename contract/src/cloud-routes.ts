import { z } from 'zod';
import { agentPath, agentRouteSchemas } from './agent-routes.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const notTheirs: Refusal = refuse(403, 'forbidden', 'It is someone else’s, or the caller may not start agents');
const noAgent = refuse(404, 'agent_not_found', 'No agent has that id');

export const cloudSessionRequest = named(
  z
    .object({
      session: z
        .string()
        .regex(/^ses_[A-Za-z0-9_-]{22}$/)
        .describe('The session, as the server this computer joined named it'),
      record_terminal: z
        .boolean()
        .describe('Whether what its own terminal shows is recorded too, from what is on its screen now'),
    })
    .strict(),
  'CloudSessionRequest',
  'The shared session an agent is recorded for.',
);

export const cloudStates = ['on', 'stopped'] as const;
export const cloudSession = named(
  z.object({
    session: z.string(),
    record_terminal: z.boolean(),
    state: z
      .enum(cloudStates)
      .describe('`stopped`: the server takes no more records of it, and what waited was dropped'),
    problem: z
      .string()
      .nullable()
      .describe(
        'Why it stopped, as the server says it; or, while `on`, why less is recorded than was asked: `no_readers` and `too_many_readers` (nothing is), `terminal_older` (its terminal was opened by an older engine, and is recorded once it starts again) and `session_full` (its terminal no longer is)',
      ),
    records: z.number().int().min(0).describe('How many records were made'),
    sent: z.number().int().min(0).describe('The last one the server took'),
    waiting: z.number().int().min(0).describe('The bytes that wait here to be sent'),
  }),
  'CloudSession',
  'How far an agent’s work is recorded.',
);

export const cloudSessionAnswer = named(
  z.object({ cloud: cloudSession.nullable().describe('null when nothing of it is recorded') }),
  'CloudSessionAnswer',
  'Whether an agent’s work is recorded for a shared session.',
);

const group = 'Cloud';

export const cloudRoutes: readonly Route[] = [
  route({
    operation: 'readCloudSession',
    method: 'GET',
    path: '/v1/agents/{id}/cloud',
    group,
    summary: 'Whether an agent’s work is recorded for a shared session',
    params: agentPath,
    answers: { 200: cloudSessionAnswer },
    refusals: [noAgent],
  }),
  route({
    operation: 'recordCloudSession',
    method: 'PUT',
    path: '/v1/agents/{id}/cloud',
    group,
    summary: 'Records an agent’s work for a shared session',
    description:
      'Needs `start`, and only for whoever started the agent, or someone at the machine. Until this is called nothing of an agent is recorded or sent. From then on the engine signs, in order, what the session is called, what it asks a person and how that was answered, the messages it is sent, and with `record_terminal` what its own terminal shows; encrypts it for the devices whose grants reach it, as the person’s root signed them; and sends it to the server this computer joined. Offline, and over a restart, the records wait on this computer. The secrets the engine keeps are blanked as they are written; one that is encoded, or drawn out of order, is not. The same session again changes `record_terminal` alone; another session ends the one before.',
    params: agentPath,
    body: cloudSessionRequest,
    answers: { 200: cloudSessionAnswer },
    refusals: [
      noAgent,
      notTheirs,
      refuse(409, 'not_joined', 'This computer hasn’t joined a server, or hasn’t reached it yet'),
      refuse(409, 'session_over', 'That session ended, or is another agent’s'),
    ],
  }),
  route({
    operation: 'endCloudSession',
    method: 'DELETE',
    path: '/v1/agents/{id}/cloud',
    group,
    summary: 'Ends an agent’s shared session',
    description:
      'Needs `start`, as `recordCloudSession` does. The last record says that nothing follows, and goes once those before it have. It can’t be taken up again: the agent is shared anew as another session. Removing the agent does the same.',
    params: agentPath,
    answers: { 204: null },
    refusals: [noAgent, notTheirs],
  }),
];
