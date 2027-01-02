import type { z } from 'zod';
import type {
  agentRecord,
  approval,
  caller,
  ceilingState,
  conversationEvent,
  conversationEvents,
  createAgentRequest,
  egressAnswers,
  egressPolicy,
  egressState,
  engineDescription,
  engineEvent,
  folderList,
  folderSandbox,
  forkedAgent,
  hook,
  hookInput,
  inbox,
  lifecycleEventTypes,
  messageSent,
  orchestratorAnswer,
  orchestratorGrant,
  orchestratorRequest,
  programStatus,
  remoteLevels,
  repositoryAnswer,
  repositoryMounted,
  repositoryRequest,
  repositorySet,
  repositorySets,
  restartAnswer,
  runtime,
  sandboxState,
  secretInput,
  secretList,
  sendMessageRequest,
  stopOrchestratedAnswer,
  stopOrchestratedRequest,
  terminalCommands,
  terminalOutput,
  terminalRecord,
} from '../index.ts';

export type Agent = z.infer<typeof agentRecord>;
export type NewAgent = z.input<typeof createAgentRequest>;
export type ForkedAgent = z.infer<typeof forkedAgent>;
export type Approval = z.infer<typeof approval>;
export type ProgramStatus = z.infer<typeof programStatus>;
export type EngineDescription = z.infer<typeof engineDescription>;
export type Caller = z.infer<typeof caller>;
export type Runtime = z.infer<typeof runtime>;
export type FolderList = z.infer<typeof folderList>;
export type InboxItem = z.infer<typeof inbox>['items'][number];
export type Egress = z.infer<typeof egressState>;
export type EgressPolicy = z.input<typeof egressPolicy>;
export type EgressAnswer = (typeof egressAnswers)[number];
export type RepositoryRequest = z.input<typeof repositoryRequest>;
export type RepositoryAnswer = z.input<typeof repositoryAnswer>;
export type RepositoryMounted = z.infer<typeof repositoryMounted>;
export type RepositorySet = z.input<typeof repositorySet>;
export type RepositorySets = z.infer<typeof repositorySets>;
export type CeilingState = z.infer<typeof ceilingState>;
export type Sandbox = z.infer<typeof sandboxState>;
export type FolderSandbox = z.infer<typeof folderSandbox>;
export type OrchestratorAnswer = z.infer<typeof orchestratorAnswer>;
export type OrchestratorGrant = z.infer<typeof orchestratorGrant>;
export type OrchestratorRequest = z.infer<typeof orchestratorRequest>;
export type StopOrchestratedAnswer = z.infer<typeof stopOrchestratedAnswer>;
export type StopOrchestratedRequest = z.infer<typeof stopOrchestratedRequest>;
export type Secret = z.infer<typeof secretList>['secrets'][number];
export type SecretInput = z.input<typeof secretInput>;
export type Terminal = z.infer<typeof terminalRecord>;
export type TerminalOutput = z.infer<typeof terminalOutput>;
export type TerminalCommands = z.infer<typeof terminalCommands>;
export type Restart = z.infer<typeof restartAnswer>;
export type ConversationEvent = z.infer<typeof conversationEvent>;
export type ConversationPage = z.infer<typeof conversationEvents>;
export type RemoteLevel = (typeof remoteLevels)[number];
export type Hook = z.infer<typeof hook>;
export type HookInput = z.input<typeof hookInput>;

export type EngineEvent = z.infer<typeof engineEvent>;
export type LifecycleEvent = Extract<EngineEvent, { type: (typeof lifecycleEventTypes)[number] }>;

export type NewMessage = z.input<typeof sendMessageRequest>;
export type MessageWhen = NonNullable<NewMessage['when']>;
export type SentMessage = z.infer<typeof messageSent>;
