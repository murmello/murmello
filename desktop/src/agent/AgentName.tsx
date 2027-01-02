import { type KeyboardEvent, useRef, useState } from 'react';
import { toast } from '../lib/toast.tsx';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { setRenaming, ui } from '../model/ui.ts';
import { useSource } from '../world.tsx';

const MOST_NAME = 80;

export function AgentName({ agent }: { agent: Agent }) {
  const renaming = useStore(ui, (state) => state.renaming === agent.id);
  if (renaming) return <Typed agent={agent} />;
  return (
    <h2
      className="clip"
      {...(agent.guest && !(agent.mine && agent.branchedFrom)
        ? {}
        : { 'data-tip': 'Double-click to rename', onDoubleClick: () => setRenaming(agent.id) })}
    >
      {agent.name}
    </h2>
  );
}

function Typed({ agent }: { agent: Agent }) {
  const source = useSource();
  const [typed, setTyped] = useState(agent.name);
  const over = useRef(false);
  const end = (keep: boolean) => {
    if (over.current) return;
    over.current = true;
    setRenaming(null);
    const name = typed.trim();
    if (!keep || !name || name === agent.name) return;
    source
      .rename(agent.id, name)
      .catch((problem: unknown) =>
        toast(problem instanceof Error ? problem.message : `${agent.name} couldn’t be renamed.`),
      );
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') end(true);
    if (event.key === 'Escape') {
      event.stopPropagation();
      end(false);
    }
  };
  return (
    <input
      className="head-name"
      type="text"
      // biome-ignore lint/a11y/noAutofocus: renaming was asked for: the keyboard goes where the name is typed
      autoFocus
      aria-label={`A new name for ${agent.name}`}
      value={typed}
      maxLength={MOST_NAME}
      onChange={(event) => setTyped(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={key}
      onBlur={() => end(true)}
    />
  );
}
