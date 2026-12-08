import { useEffect } from 'react';
import { type CommandGroup, commandGroups, type OwnCommand, ownCommands } from '../model/commands.ts';
import type { Agent, RuntimeCommand } from '../model/types.ts';
import { useWorld } from '../world.tsx';

/** No models listed yet: one list, so reading the world twice gives the same answer. */
const noModels: { id: string; name: string }[] = [];
const noCommands: RuntimeCommand[] = [];

/** The models an agent can be given: its conversation's, else its coding agent's as the engine listed them (an agent at
 *  rest says nothing until it wakes). */
export function useModels(agent: Agent) {
  const said = useWorld((world) => world.conversations[agent.id]?.models);
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === agent.runtime));
  return said?.length ? said : (runtime?.models ?? noModels);
}

/** Every `/` command an agent's reply box offers, in the menu's groups, and Murmello's own among them. */
export function useCommands(agent: Agent): { own: OwnCommand[]; groups: CommandGroup[] } {
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === agent.runtime));
  const talk = useWorld((world) => world.conversations[agent.id]);
  const models = useModels(agent);
  const said = talk?.commands ?? noCommands;
  // An agent at rest says its commands only once it wakes: until then, the ones its coding agent said last.
  useEffect(() => {
    if (said.length) keepCommands(agent.runtime, said);
  }, [said, agent.runtime]);
  const theirs = said.length ? said : commandsKept(agent.runtime);
  const fast = talk?.fast;
  const own: OwnCommand[] = [
    ...ownCommands.slice(0, 2),
    ...(models.length ? [{ name: 'model', hint: '[model]', description: 'Choose the model it answers with' }] : []),
    ...(talk?.efforts?.length ? [{ name: 'effort', hint: '[effort]', description: 'Choose how hard it thinks' }] : []),
    ...(fast !== null && fast !== undefined
      ? [{ name: 'fast', hint: '[on|off]', description: fast ? 'Turn fast mode off' : 'Turn fast mode on' }]
      : []),
    ...(runtime?.modes.some((mode) => mode.id === 'plan')
      ? [{ name: 'plan', description: 'Plan before making changes' }]
      : []),
    ...ownCommands.slice(2),
  ];
  return { own, groups: commandGroups(own, theirs, runtime?.name ?? 'Coding agent') };
}

/** The commands each coding agent said last, by its runtime, kept on this machine. */
const COMMANDS = 'murmello.commands';
function commandsKept(runtime: string): RuntimeCommand[] {
  try {
    const all = JSON.parse(localStorage.getItem(COMMANDS) ?? '{}') as Record<string, RuntimeCommand[]>;
    return Array.isArray(all[runtime]) ? all[runtime] : noCommands;
  } catch {
    return noCommands;
  }
}
function keepCommands(runtime: string, list: RuntimeCommand[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(COMMANDS) ?? '{}') as Record<string, RuntimeCommand[]>;
    all[runtime] = list;
    localStorage.setItem(COMMANDS, JSON.stringify(all));
  } catch {
    // No storage: an agent at rest lists only Murmello's own commands.
  }
}
