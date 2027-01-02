import { CopyText } from '../agent/CommandOutput.tsx';
import type { Agent } from '../model/types.ts';
import { useWorld } from '../world.tsx';

export function ApproveThere({ agent }: { agent: Agent }) {
  const name = useWorld((world) => world.machines.find(({ id }) => id === agent.machine)?.name ?? 'that machine');
  const line = `~/.murmello/bin/murmello sandbox ${agent.id} --approve`;
  return (
    <div className="sb-there">
      <p>{`Only ${name} itself can approve this. Run this there:`}</p>
      <div className="code">
        <span>{line}</span>
        <CopyText text={line} label="Copy the command" />
      </div>
    </div>
  );
}
