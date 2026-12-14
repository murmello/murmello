import { EngineClient as Reach } from '@murmello/contract/client';
import { Conversation } from './conversation.ts';

export class EngineClient extends Reach {
  conversation(agent: string): Conversation {
    return new Conversation(this, agent);
  }
}
