import { type KeyboardEvent, useEffect, useRef } from 'react';
import { Icon } from '../kit.tsx';
import { programIn } from '../lib/command.ts';
import { agentKinds, kindName, startable } from '../model/agent-kinds.ts';
import { useKept } from '../model/kept.ts';
import { useStore } from '../model/store.ts';
import { useSource } from '../world.tsx';
import { showSettings } from './Settings.tsx';

const OWN_SHELL = '';

function lacks(all: boolean, several: boolean, environment: string | null): string | null {
  const them = several ? 'them' : 'it';
  if (environment)
    return `${all ? 'None of these programs is on this machine, but a terminal works. ' : ''}The setup commands of “${environment}” can add ${them}, in Settings under Environments: build it again, then start a new machine.`;
  return all
    ? 'None of these programs is on this machine yet. A terminal works, and you can install one from it.'
    : null;
}

export function StarterList({
  machine,
  ready,
  start,
  done,
}: {
  machine: string;
  ready: boolean;
  start: (line: string) => void;
  done: (() => void) | undefined;
}) {
  const kinds = startable(useStore(agentKinds, (state) => state));
  const source = useSource();
  const programs = [...new Set(kinds.flatMap((kind) => programIn(kind.command) ?? []))].sort();
  const found = useKept(
    programs.length ? `programs:${machine}:${programs.join(',')}` : null,
    () => source.programs(programs, machine),
    { lasting: true },
  );
  const { again } = found;
  useEffect(() => {
    const look = () => void again();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [again]);
  const missing = (command: string) => found.value?.missing.includes(programIn(command) ?? '') === true;
  const without = kinds.filter((kind) => missing(kind.command)).length;
  const note = without ? lacks(without === kinds.length, without > 1, found.value?.environment ?? null) : null;
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])];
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
          disabled={!ready || missing(kind.command)}
          onClick={() => start(kind.command)}
        >
          <Icon name="agents" />
          <span className="grow clip">
            {kindName(kind)}
            {missing(kind.command) ? <small>Not installed on this machine</small> : null}
          </span>
        </button>
      ))}
      {note ? <p className="starter-lacks">{note}</p> : null}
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
