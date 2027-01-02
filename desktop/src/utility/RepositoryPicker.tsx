import { Picker } from '../lib/Picker.tsx';
import { modifiedOf } from '../model/repositories.ts';
import type { Agent } from '../model/types.ts';
import { useSource, useWorld } from '../world.tsx';

export function RepositoryPicker({ agent, every }: { agent: Agent; every?: boolean }) {
  const source = useSource();
  const workspace = useWorld((world) => world.workspaces[agent.id]);
  const held = workspace?.held ?? [];
  const at = workspace?.at ?? null;
  const offered = every ? held : modifiedOf(held, workspace?.at);
  if (!agent.mounts || !offered.length) return null;
  const mounted = new Map(agent.mounts.map((each) => [each.name, each]));
  return (
    <Picker
      label="Repository"
      look={every ? 'chip' : 'tool'}
      icon="folder"
      value={at}
      options={offered.map((each) => ({
        id: each.path,
        name: each.path,
        note: each.modified ? (mounted.get(each.path)?.branch ?? 'Changed') : 'No changes',
      }))}
      onPick={(path) => source.repositories.show(agent.id, path)}
    />
  );
}
