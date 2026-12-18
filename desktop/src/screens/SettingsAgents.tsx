import { useState } from 'react';
import { Button, IconButton } from '../kit.tsx';
import {
  type AgentKind,
  addKind,
  agentKinds,
  changeKind,
  kindName,
  MOST,
  moveKind,
  removeKind,
} from '../model/agent-kinds.ts';
import { useStore } from '../model/store.ts';

function Kind({ kind, at, count, fresh }: { kind: AgentKind; at: number; count: number; fresh: boolean }) {
  const named = kindName(kind);
  return (
    <li className="ia">
      <div className="ia-head">
        <div className="field">
          <input
            type="text"
            spellCheck={false}
            maxLength={40}
            placeholder="Name"
            aria-label="Name"
            // biome-ignore lint/a11y/noAutofocus: the one just added is the one being named
            autoFocus={fresh}
            value={kind.name}
            onChange={(event) => changeKind(kind.id, { name: event.target.value })}
          />
        </div>
        <span className="grow" />
        <IconButton icon="up" small label="Move earlier" disabled={at === 0} onClick={() => moveKind(kind.id, -1)} />
        <IconButton
          icon="down"
          small
          label="Move later"
          disabled={at === count - 1}
          onClick={() => moveKind(kind.id, 1)}
        />
        <IconButton icon="x" small label={`Remove ${named}`} onClick={() => removeKind(kind.id)} />
      </div>
      <div className="field mono kind-runs">
        <input
          type="text"
          spellCheck={false}
          maxLength={400}
          placeholder="The command it runs"
          aria-label={`The command ${named} runs`}
          value={kind.command}
          onChange={(event) => changeKind(kind.id, { command: event.target.value })}
        />
      </div>
    </li>
  );
}

export function AgentKinds() {
  const kinds = useStore(agentKinds, (state) => state);
  const [fresh, setFresh] = useState<string | null>(null);
  return (
    <>
      <h6>Agents you start</h6>
      <p className="ia-about">
        Each one is a command that New agent runs in a terminal, in the folder you pick. Anything your shell runs works,
        so a command that sets its own settings folder or account is a profile of its own. Terminal is always there too,
        for a command typed on the spot.
      </p>
      {kinds.length ? (
        <ul className="list rows ia-list">
          {kinds.map((kind, at) => (
            <Kind key={kind.id} kind={kind} at={at} count={kinds.length} fresh={fresh === kind.id} />
          ))}
        </ul>
      ) : null}
      <div className="ia-foot">
        <Button kind="sec" small icon="plus" disabled={kinds.length >= MOST} onClick={() => setFresh(addKind())}>
          Add an agent
        </Button>
      </div>
    </>
  );
}
