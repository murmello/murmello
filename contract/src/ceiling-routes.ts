import { z } from 'zod';
import { agentRouteSchemas } from './agent-routes.ts';
import { type Route, route } from './route.ts';

const named = <T extends z.ZodType>(schema: T, id: string, description: string): T => {
  agentRouteSchemas.add(schema, { id, description });
  return schema;
};

export const ceilingLevels = ['off', 'standard', 'read-only'] as const;

export const ceiling = named(
  z.object({
    sandbox: z
      .enum(ceilingLevels)
      .describe(
        'The loosest an agent may run: `off` is in no sandbox. Counts when an agent is made and when it starts',
      ),
    hosts: z
      .array(z.string())
      .nullable()
      .describe(
        'The only domains that may be reached, whoever allows them, besides those the agent’s own service needs; null is any. Counts from the next request, and for an agent not held before, from its next start. A program in no sandbox that ignores the engine’s proxy isn’t held back',
      ),
    setup: z.boolean().describe('Whether what a repository asks to run may run once a person approves it'),
  }),
  'Ceiling',
  'The most that agents on this machine may be given.',
);

export const ceilingState = named(
  z.object({
    ceiling: ceiling
      .nullable()
      .describe(
        'The stricter, in each part, of the organization’s policy and of `ceiling.json`; null when nothing limits',
      ),
    version: z.number().int().nullable().describe('The version of the organization’s policy it has; null without one'),
    organization: z
      .string()
      .nullable()
      .describe('The address of the organization whose policy it is; null when it has none, `ceiling.json` aside'),
    left: z
      .boolean()
      .describe('Whether this machine has left that organization, whose policy then holds until `clearCeiling`'),
    problem: z
      .string()
      .nullable()
      .describe('Why the strictest holds for now, in words for the person: a policy or a file that can’t be read'),
  }),
  'CeilingState',
  'What limits the agents on this machine.',
);

export const ceilingRoutes: readonly Route[] = [
  route({
    operation: 'readCeiling',
    method: 'GET',
    path: '/v1/ceiling',
    group: 'Ceiling',
    summary: 'The most that agents on this machine may be given',
    description:
      'Set by the organization this machine was joined to, which signs it, or by whoever sets the machine up, as `ceiling.json` in the engine’s folder: a `Ceiling`. No approval goes beyond it: what would is refused as `over_ceiling`, whose `reason` says why in words for the person.',
    answers: { 200: ceilingState },
    refusals: [],
  }),
  route({
    operation: 'clearCeiling',
    method: 'DELETE',
    path: '/v1/ceiling',
    group: 'Ceiling',
    summary: 'Lifts the policy of an organization this machine has left',
    description:
      'Only for whoever is at the machine: no driver, and nobody who comes from another computer. `ceiling.json` stays as it is.',
    answers: { 200: ceilingState },
    refusals: [
      { status: 403, code: 'forbidden', when: 'The caller isn’t at the machine' },
      { status: 409, code: 'still_joined', when: 'The machine is joined: it leaves first (`leaveTunnel`)' },
    ],
  }),
];
