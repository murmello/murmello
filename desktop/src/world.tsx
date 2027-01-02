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

export function agentIn(world: World, id: string | undefined): Agent | undefined {
  const side = world.workspaceAgent;
  return world.agents.find((each) => each.id === id) ?? (side && side.id === id ? side : undefined);
}

export function useWorld<S>(pick: (world: World) => S): S {
  return useStore(useSource().world, pick);
}

export const useReached = (machine: string): boolean =>
  useWorld((world) => (world.machines.find((each) => each.id === machine)?.state ?? 'ready') === 'ready');
