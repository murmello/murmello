// The engine's own client, which this package builds on: its types, and what it throws. `discover` and `EngineClient`
// are this package's, which add the conversation to the engine's own.
export type * from '@murmello/contract/client';
export { DiscoveryError, EngineError, engineFolder } from '@murmello/contract/client';
export {
  type Answers,
  allows,
  type BackgroundTask,
  type Choice,
  type Command,
  type ContextUsage,
  Conversation,
  type Item,
  type McpServer,
  type Mode,
  type Option,
  type Panel,
  type PanelName,
  type PanelRow,
  type PanelSection,
  type PlanEntry,
  type Question,
  type Subagent,
  type TurnUsage,
} from './conversation.ts';
export { discover } from './discover.ts';
export { EngineClient } from './engine.ts';
