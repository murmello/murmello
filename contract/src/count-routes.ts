import { z } from 'zod';
import { agentRouteSchemas } from './agent-routes.ts';
import { type Refusal, type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};
const refuse = (status: number, code: string, when: string): Refusal => ({ status, code, when });
const notOwner = refuse(403, 'forbidden', 'The caller isn’t the owner');

export const countedDay = named(
  z.object({
    day: z.string().describe('In UTC, such as `2027-01-01`'),
    sessions: z.number().int().min(1).max(200).describe('How many agents worked that day; 200 stands for more, too'),
    sandboxed: z.number().int().min(0).max(200).describe('How many of those were sandboxed'),
  }),
  'CountedDay',
  'How much this computer was used in a day. These three are all that is sent.',
);

export const counts = named(
  z.object({
    on: z.boolean(),
    to: z
      .string()
      .nullable()
      .describe('The server it goes to, which is the one this computer joined; null without one'),
    since: z
      .string()
      .nullable()
      .describe('The first day that is counted, which is the day after it was turned on; null while it is off'),
    waiting: z.array(countedDay).describe('Today as far as it is counted, and the days that aren’t sent yet'),
    sent: z
      .array(countedDay)
      .describe('What was said for the last 7 days, sent once whether it arrived or not, newest first'),
  }),
  'Counts',
  'Whether this computer’s daily use is counted and sent, and every number of it.',
);

export const countsRequest = named(
  z.object({ on: z.boolean() }).strict(),
  'CountsRequest',
  'Whether to count and send this computer’s daily use.',
);

const group = 'Engine';

export const countRoutes: readonly Route[] = [
  route({
    operation: 'readCounts',
    method: 'GET',
    path: '/v1/counts',
    group,
    summary: 'Whether this computer’s daily use is counted and sent',
    description: 'Needs `admin`.',
    answers: { 200: counts },
    refusals: [notOwner],
  }),
  route({
    operation: 'setCounts',
    method: 'PUT',
    path: '/v1/counts',
    group,
    summary: 'Starts or ends counting and sending this computer’s daily use',
    description:
      'Needs `admin`: only the owner, on this computer, turns it on, and no organization’s policy can. Off until then, and nothing is counted while it is off. On, the engine counts the agents that worked in a day (UTC) and how many of them were sandboxed, starting with the day after this, and once a day is over sends the server this computer joined the day and those two numbers, once. A day without work, and one that couldn’t be sent for 7 days, never is. Turning it off forgets what was counted here and not sent. It holds for that one server: having left it, this is off again.',
    body: countsRequest,
    answers: { 200: counts },
    refusals: [notOwner, refuse(409, 'not_joined', 'This computer hasn’t joined a server')],
  }),
];
