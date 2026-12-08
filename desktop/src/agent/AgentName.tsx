import { type KeyboardEvent, useRef, useState } from 'react';
import { toast } from '../lib/toast.tsx';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { setRenaming, ui } from '../model/ui.ts';
import { useSource } from '../world.tsx';

/** The most letters of an agent's name, as its engine keeps it. */
const MOST_NAME = 80;

/** An agent's name in its conversation's head. Asked to rename it (its menus, or a double click on the name), the name
 *  is typed where it stands. An agent the person never named is called what its session is titled, which may change
 *  as it works; a name given here stays. */
export function AgentName({ agent }: { agent: Agent }) {
  const renaming = useStore(ui, (state) => state.renaming === agent.id);
  if (renaming) return <Typed agent={agent} />;
  return (
    <h2 className="clip" data-tip="Double-click to rename" onDoubleClick={() => setRenaming(agent.id)}>
      {agent.name}
    </h2>
  );
}

/** The name being typed: Return, or the keyboard leaving the field, keeps it; Escape leaves the name as it was. */
function Typed({ agent }: { agent: Agent }) {
  const source = useSource();
  const [typed, setTyped] = useState(agent.name);
  // Return keeps the name and takes the field away, which also takes the keyboard out of it: kept once.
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
      // Escape here is the field's alone: nothing behind it closes with it.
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
