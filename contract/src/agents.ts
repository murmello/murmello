import { z } from 'zod';
import type { SchemaRegistry } from './route.ts';

export const agentSchemas: SchemaRegistry = z.registry();
const named = <T extends z.ZodType>(schema: T, id: string, description: string, examples?: unknown[]): T => {
  agentSchemas.add(schema, { id, description, ...(examples ? { examples } : {}) });
  return schema;
};

export const agentId = z.string().regex(/^agt-[0-9a-f]{12}$/);
export const profileId = z.string().regex(/^prf-[0-9a-f]{12}$/);
export const ownProfile = 'own';
export const workspaceProfile = 'prf-000000000000';

export const runtimeType = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export type RuntimeType = z.infer<typeof runtimeType>;

export const terminalRuntime = 'terminal';

export const agentTerminalName = 'agent';

export const recordRevision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const agentStates = ['created', 'starting', 'running', 'waiting-user', 'idle', 'failed', 'ended'] as const;

export const computerStates = ['working', 'asking', 'paused', 'stopped', 'resting'] as const;

export const worktreeFinishes = ['ask', 'turn', 'keep'] as const;

export const branchName = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/)
  .refine((name) => !name.includes('..') && !name.endsWith('/') && !name.endsWith('.lock'));

export const agentWorktree = named(
  z.object({
    path: z.string().describe('The worktree’s folder'),
    base: z.union([z.literal('current'), z.literal('default'), z.object({ branch: z.string() })]),
    branch: z.string(),
    adopted: z
      .literal(true)
      .optional()
      .describe(
        'Set for a worktree its coding agent made or entered itself, mid-conversation, which the engine took up; absent for one the engine made with the agent',
      ),
  }),
  'AgentWorktree',
  'The worktree of its folder’s repository an agent works in, and its branch.',
);

export const activityStepWords = {
  turn: 'Working',
  execute: 'Running a command',
  edit: 'Editing a file',
  write: 'Editing a file',
  delete: 'Deleting a file',
  move: 'Moving a file',
  read: 'Reading a file',
  search: 'Searching',
  fetch: 'Fetching a page',
  think: 'Thinking…',
  other: 'Using a tool',
} as const;

export const agentActivity = named(
  z.object({
    step: z
      .string()
      .describe(
        `One of ${[...new Set(Object.values(activityStepWords))].map((word) => `"${word}"`).join(', ')}; never what a tool was given. A terminal agent's is its program's own words, the message or title it reports`,
      ),
    since: z.string().describe('When this step began'),
  }),
  'AgentActivity',
  'What an agent is doing now, as its card and rows show it.',
);

export const terminalNamePattern = /^(agent|shell(-([2-9]|[1-9][0-9]{1,2}))?)$/;

export const programStatus = z.object({
  state: z
    .enum(['idle', 'working', 'done', 'blocked', 'error'])
    .describe("At rest; running; finished something the person hasn't looked at; waiting on the person; failed"),
  kind: z.enum(['permission', 'question', 'auth']).optional().describe('What a blocked program needs from the person'),
  progress: z.number().int().min(0).max(100).optional(),
  app: z.string().optional().describe('A stable name for the program, to match on'),
  title: z.string().optional().describe("A short label, in the program's own words"),
  msg: z.string().optional().describe("One line saying what it is doing or waits for, in the program's own words"),
  since: z.number().int().describe('When its state last changed (Unix ms)'),
});

export const agentNotice = named(
  z
    .object({
      code: z.string().describe('What happened, as a code an app has a sentence for'),
      path: z.string().describe('Where in the folder, relative to it; empty for the folder itself'),
      at: z.string().describe('When the engine noticed it'),
    })
    .passthrough(),
  'AgentNotice',
  'What the engine noticed about an agent’s folder.',
);

const secretName = z.string().regex(/^[a-z0-9-]{1,40}$/);

export const egressPolicy = named(
  z
    .object({
      allow: z
        .array(z.string())
        .optional()
        .describe(
          'The domains it reaches without asking: `example.com` for that one alone, `*.example.com` for those under it, `*` for any. Each on ports 80 and 443, or on the one it names: `example.com:8443`',
        ),
      secrets: z
        .array(secretName)
        .optional()
        .describe('The secrets used for it, by name (`listSecrets`), at most one for the same variables'),
    })
    .strict(),
  'EgressPolicy',
  'What an agent may reach, and the secrets the engine puts on its requests.',
);

export const egressQuestion = named(
  z.object({
    id: z.string().describe('What `answerEgressQuestion` names'),
    host: z.string().describe('The domain or address it asks for'),
    port: z.number().int(),
    since: z.string(),
  }),
  'EgressQuestion',
  'A domain an agent asked for that it isn’t allowed. What asked waits until the person answers, for an hour at most.',
);
export type EgressQuestion = z.infer<typeof egressQuestion>;

export const repositoryAccess = ['ro', 'rw'] as const;

export const repositoryMount = named(
  z.object({
    name: z.string().describe('Its folder in the workspace'),
    access: z
      .enum(repositoryAccess)
      .describe('`rw`: the agent changes it, on a branch of its own. `ro`: it only reads it'),
    source: z.string().describe('The person’s own copy, a full path on this machine; out of the agent’s reach'),
    origin: z.string().nullable().describe('The address of its `origin`, without credentials'),
    branch: z.string().nullable().describe('The branch it is on; with `rw`, one made for the agent'),
    base: z.string().nullable().describe('The branch of the person’s copy it was taken from'),
    startedAt: z.string().describe('The commit it was taken at'),
    addedAt: z.string(),
  }),
  'RepositoryMount',
  'A repository in an agent’s workspace: a copy of its own, whose commits reach its branch in the person’s copy after each turn, and while an app shows it.',
);
export type RepositoryMount = z.infer<typeof repositoryMount>;

export const agentWorkspace = named(
  z.object({
    path: z.string().describe('The workspace’s folder; in a sandbox on Linux it is at `/workspace` too'),
    mounts: z.array(repositoryMount),
  }),
  'AgentWorkspace',
  'The folder that holds an agent’s repositories, one folder each.',
);

export const repositoryQuestion = named(
  z.object({
    id: z.string().describe('What `answerRepositoryQuestion` names'),
    asked: z.string().describe('The repository, as the agent named it'),
    access: z.enum(repositoryAccess),
    reason: z.string().nullable().describe('What it needs it for, in the agent’s words'),
    folder: z
      .string()
      .nullable()
      .describe('The person’s copy it would be given; null when none is known on this machine'),
    origin: z
      .string()
      .nullable()
      .describe('The address it would be cloned from, when `folder` is null; both null: the person names a folder'),
    since: z.string(),
  }),
  'RepositoryQuestion',
  'A repository an agent asks for while it works. It has nothing of it until the person answers.',
);
export type RepositoryQuestion = z.infer<typeof repositoryQuestion>;

export const sharings = ['private', 'view', 'control'] as const;

export const sandboxProfiles = ['standard', 'read-only'] as const;

export const sandboxAsks = named(
  z.object({
    file: z.string().describe('The file that asks, in the repository'),
    mark: z.string().describe('What `approveSandbox` names: it changes with what is asked'),
    allow: z.array(z.string()).describe('The domains it asks to reach'),
    afterWorktree: z
      .string()
      .nullable()
      .describe('The command it asks to run once in the agent’s folder, inside the sandbox, before the agent starts'),
    approved: z.boolean(),
    over: z
      .string()
      .nullable()
      .describe('Why none of it can be given, approved or not, in words for the person; null when it can'),
  }),
  'SandboxAsks',
  'What a repository asks for its sandboxed agents beyond what a sandbox gives. None of it is given until the person approves it.',
);

export const mostOrchestrated = 32;
export const orchestratedByDefault = 8;
export const machineId = z
  .string()
  .regex(/^m_[a-z2-7]{32}$/)
  .describe('A machine, as its workspace names it');

export const unsentReasons = ['ended', 'declined', 'not-shown', 'interrupted'] as const;
export const heldMessage = named(
  z.object({
    id: z.string(),
    text: z.string(),
    since: z.string().describe('When the engine took it'),
    asks: z
      .string()
      .optional()
      .describe(
        'What its program asks, in its own words; absent when only its terminal says it (the agent is `waiting-user`), or when it is still starting',
      ),
    sending: z.literal(true).optional().describe('The question is over, and it is being typed in'),
    unsent: z
      .enum(unsentReasons)
      .optional()
      .describe(
        'It was not sent and will not be, and why. `ended`: the program ended first, as it does when told no. `declined`: the person turned the question down, and the program went to its list of sessions. `not-shown`: the program did not take it in, or read no key for two minutes; its text may be there unsent. `interrupted`: the engine stopped while typing it, so look before sending it again',
      ),
  }),
  'HeldMessage',
  'A message a terminal agent’s program could not take yet, because it asks the person something first or is still starting.',
);

export const agentRecord = named(
  z.object({
    id: agentId,
    name: z.string(),
    named: z
      .boolean()
      .optional()
      .describe(
        'Whether the person named it (`renameAgent`, or `name` when it was made). One they didn’t takes its name from its coding agent’s session: its title, as its driver says it (`reportTitle`)',
      ),
    runtime: z.object({ type: runtimeType, version: z.string() }),
    state: z.enum(agentStates),
    revision: recordRevision,
    createdAt: z.string(),
    updatedAt: z.string(),
    reason: z
      .string()
      .nullable()
      .describe(
        'Why it is in its state, when that says more (a failure’s code). A terminal agent’s: the message its program reports with `error`, or, once it ended, `exit <code>` or `signal`',
      ),
    turnFailed: z
      .boolean()
      .optional()
      .describe(
        'Whether its last turn ended in an error, as its program reports it; `reason` holds the message, when there was one. Only a terminal agent’s. False once it goes on',
      ),
    folder: z.string().describe('The folder it works in, a full path on this machine'),
    worktree: agentWorktree.nullable().describe('The worktree it works in; null when it works in the folder itself'),
    workspace: agentWorkspace
      .optional()
      .describe('The repositories it works in, when it was made with `repositories`; it has no `worktree` then'),
    directory: z
      .string()
      .nullable()
      .describe(
        'Where its coding agent’s session is now, a full path, when it changed its working folder to somewhere other than its worktree or its folder; null while it is there. Its files and git are still read where it works',
      ),
    stackedOn: agentId
      .optional()
      .describe('The agent whose work it started from (`createAgent`), which may be gone since; absent for any other'),
    reads: z
      .array(agentId)
      .optional()
      .describe('The agents it is linked to, whose changes it may read (`linkAgents`); absent when none'),
    owner: z
      .string()
      .optional()
      .describe(
        'The account of whoever started it from another computer; absent when it was started at this one, and then it is its own person’s (`joined.account` of `readTunnel`)',
      ),
    shared: z
      .enum(sharings)
      .optional()
      .describe('What everyone else who reaches this machine may do with it (`shareAgent`); absent is `private`'),
    branching: z
      .object({ most: z.number().int().min(1).max(8).describe('How many of them may run at once, of everyone’s') })
      .optional()
      .describe(
        'Whoever may use it may also start agents of their own from it (`branchAgent`); absent while its owner hasn’t allowed it (`allowBranching`). Not said to who may only look',
      ),
    branchedFrom: z
      .object({
        agent: agentId.describe('The agent it was started from, which may be gone since'),
        owner: z
          .string()
          .optional()
          .describe(
            'The account of that agent’s owner, who sees this one and may stop it; absent when that one was started at this machine',
          ),
        over: z
          .literal(true)
          .optional()
          .describe('Its `owner` lost it, and it was stopped; what it made is still there, its source’s owner’s'),
      })
      .optional()
      .describe(
        'It was started with `branchAgent`, by its `owner`, from someone else’s agent, on whose machine and with whose sign-in it runs; absent for any other',
      ),
    activity: agentActivity.nullable().describe('What it is doing now; null between turns'),
    waiting: z
      .object({
        approvalId: z.string().describe('What an `answer` in its conversation names'),
        what: z.enum(['approval', 'question']),
        since: z.string(),
      })
      .nullable()
      .describe('The approval its turn waits for; null when none does. The inbox says it whole'),
    waitingTerminals: z
      .array(z.object({ session: z.string().regex(terminalNamePattern), since: z.string() }))
      .describe("Its terminals whose program says it can't go on without the person, each by its name and since when"),
    waitingEgress: z
      .array(egressQuestion)
      .optional()
      .describe('The domains it waits to be let reach; absent when none. Only an agent whose way out the engine holds'),
    waitingRepositories: z
      .array(repositoryQuestion)
      .optional()
      .describe('The repositories it asks for; absent when none. Only an agent with a `workspace`'),
    heldMessage: heldMessage
      .optional()
      .describe(
        'The message that waits for its program’s question to be answered, or was not sent after all (`unsent`); that stays until another message goes in. Only a terminal agent',
      ),
    notices: z.array(agentNotice),
    sandbox: z
      .boolean()
      .describe(
        'Whether it was made sandboxed: its shell commands confined (a terminal agent’s whole program), the engine’s own files out of its reach',
      ),
    sandboxProfile: z
      .enum(sandboxProfiles)
      .optional()
      .describe('The profile it was made with, for a terminal agent given one by name; `readSandbox` says what counts'),
    command: z
      .array(z.string())
      .optional()
      .describe(
        'A terminal agent’s program and its arguments, run in its `agent` terminal; absent for any other agent',
      ),
    profile: profileId
      .nullable()
      .optional()
      .describe(
        'The profile it was made on: its coding agent reads its settings, and keeps its conversations and its sign-in, in that profile’s folder. Null or absent: the person’s own',
      ),
    endedAt: z
      .string()
      .nullable()
      .optional()
      .describe(
        'When it ended; null or absent while it hasn’t, and again once it is started. An ended agent is removed, as `deleteAgent` removes it, once it has been ended for the engine’s `endedKeptDays`, unless it is `unlanded`',
      ),
    unlanded: z
      .enum(['changes', 'commits'])
      .nullable()
      .optional()
      .describe(
        'What an ended agent’s worktree holds that removing it would lose, or lose sight of: `changes` never committed, else `commits` its base doesn’t have. Read when it ends and every hour after; one that holds either is kept. Null or absent: nothing, or it hasn’t ended',
      ),
    computer: z
      .object({
        app: z.string().describe('The app it uses, used last, or asks to use'),
        state: z
          .enum(computerStates)
          .describe(
            'It works in the app; asks the person to be let; waits while they have the app; was stopped by them; or has used it and rests',
          ),
      })
      .nullable()
      .optional()
      .describe('What it does in the apps on this computer; null or absent when it has used none since it started'),
    startedBy: z
      .object({
        machine: machineId.nullable().describe('The machine the orchestrator runs on; null for this one'),
        session: agentId.describe('The orchestrator, on that machine'),
        name: z.string().describe('What it was called then'),
        account: z
          .string()
          .nullable()
          .describe('The person who signed that it may; null for one on this machine, which its own person let'),
      })
      .optional()
      .describe('The orchestrator that started it; absent for an agent the person started'),
    orchestrator: z
      .object({
        key: z.string().describe('The key its grant has to name, 32 bytes, base64url'),
        most: z
          .number()
          .int()
          .min(1)
          .max(mostOrchestrated)
          .describe('How many agents it started may run at once, over all machines'),
        since: z.string().describe('When the person put the switch on'),
        machines: z.array(machineId).describe('The machines its grant names; empty while it has none'),
        account: z.string().nullable().describe('The person who signed the grant'),
        expires: z.number().int().nullable().describe('When the grant is over, in seconds since 1970'),
      })
      .optional()
      .describe('Present when the person made it an orchestrator'),
  }),
  'AgentRecord',
  'An agent on this machine.',
);
export type AgentRecord = z.infer<typeof agentRecord>;
