import { EngineClient as Reach } from '@murmello/contract/client';
import { Conversation } from './conversation.ts';

/** The engine's own client (`@murmello/contract/client`), which also holds each agent's conversation for an app. */
export class EngineClient extends Reach {
  /** An agent's conversation, not yet open: `start` opens it (or the first `send`). */
  conversation(agent: string): Conversation {
    return new Conversation(this, agent);
  }
}
