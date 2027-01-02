import { useStore } from '../model/store.ts';
import { startFrom } from '../model/ui.ts';
import { useWorld } from '../world.tsx';
import { AgentStarter } from './AgentStarter.tsx';
import { BranchStarter } from './BranchStarter.tsx';

export function Starter({ id, done }: { id: string; done?: () => void }) {
  const from = useStore(startFrom, (state) => state);
  const agent = useWorld((world) => world.agents.find((each) => each.id === from));
  return agent ? (
    <BranchStarter from={agent} done={done} key={agent.id} />
  ) : (
    <AgentStarter id={id} {...(done ? { done } : {})} />
  );
}
