import { createContext, useContext } from 'react';
import type { Source } from './model/source.ts';
import { useStore } from './model/store.ts';
import type { Agent, World } from './model/types.ts';

const Context = createContext<Source | null>(null);

export const SourceProvider = Context.Provider;

export function useSource(): Source {
  const source = useContext(Context);
  if (!source) throw new Error('A screen was drawn outside a source of its world.');
  return source;
}

/** An agent by its id, wherever the world holds it: among the agents, or the Workspace agent. */
export function agentIn(world: World, id: string | undefined): Agent | undefined {
  const side = world.workspaceAgent;
  return world.agents.find((each) => each.id === id) ?? (side && side.id === id ? side : undefined);
}

/** The part of the world a component shows (see `useStore` for what `pick` may return). */
export function useWorld<S>(pick: (world: World) => S): S {
  return useStore(useSource().world, pick);
}
