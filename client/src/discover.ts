import { type DiscoverOptions, discover as find } from '@murmello/contract/client';
import { EngineClient } from './engine.ts';

/** This computer's engine (`discover` of `@murmello/contract/client`), as a client that holds conversations. */
export function discover(options: DiscoverOptions = {}): Promise<EngineClient> {
  return find(options, (found) => new EngineClient(found));
}
