import { type KeyboardEvent, useRef } from 'react';
import { Icon } from '../kit.tsx';
import { agentKinds, kindName, startable } from '../model/agent-kinds.ts';
import { useStore } from '../model/store.ts';
import { showSettings } from './Settings.tsx';

const OWN_SHELL = '';

export function StarterList({
  ready,
  start,
  done,
}: {
  ready: boolean;
  start: (line: string) => void;
  done: (() => void) | undefined;
}) {
  const kinds = startable(useStore(agentKinds, (state) => state));
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length]?.focus();
  };
  return (
    <div className="starter-list" role="menu" aria-label="What it runs" ref={list} onKeyDown={move}>
      <button type="button" className="mi" role="menuitem" disabled={!ready} onClick={() => start(OWN_SHELL)}>
        <Icon name="terminal" />
        <span className="grow clip">Terminal</span>
      </button>
      {kinds.map((kind) => (
        <button
          type="button"
          className="mi"
          role="menuitem"
          key={kind.id}
          disabled={!ready}
          onClick={() => start(kind.command)}
        >
          <Icon name="agents" />
          <span className="grow clip">{kindName(kind)}</span>
        </button>
      ))}
      <button
        type="button"
        className="mi"
        role="menuitem"
        onClick={() => {
          done?.();
          showSettings('agents');
        }}
      >
        <Icon name="plus" />
        <span className="grow clip">Add an agent…</span>
      </button>
    </div>
  );
}
