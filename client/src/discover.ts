import { type DiscoverOptions, discover as find } from '@murmello/contract/client';
import { EngineClient } from './engine.ts';

export function discover(options: DiscoverOptions = {}): Promise<EngineClient> {
  return find(options, (found) => new EngineClient(found));
}
