import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { agentKinds, kindName, startable } from '../model/agent-kinds.ts';
import { useKept } from '../model/kept.ts';
import { type Profile, profilesKept } from '../model/profiles.ts';
import { useStore } from '../model/store.ts';
import { go, rememberStart, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';
import { showSettings } from './Settings.tsx';

const NO_PROFILES: Profile[] = [];
const TERMINAL_RUNTIME = 'terminal';
const OWN_SHELL = '';

export function AgentStarter({ id, done }: { id: string; done?: () => void }) {
  const source = useSource();
  const folders = useStore(ui, (state) => state.folders);
  const machines = useWorld((world) => world.machines);
  const reached = machines.filter((each) => each.state === 'ready');
  const [machine, setMachine] = useState('this');
  const here = machine === 'this';
  const kinds = startable(useStore(agentKinds, (state) => state));
  const [folder, setFolder] = useState(folders.this?.[0] ?? '~');
  const pickMachine = (next: string) => {
    setMachine(next);
    setFolder(folders[next]?.[0] ?? '~');
  };
  const started = useStore(ui, (state) => state.started);
  const [repository, setRepository] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: string | null) => {
      if (current) setRepository(found);
    };
    if (here) source.repository(tidyFolder(folder)).then(answer, () => answer(null));
    else answer(tidyFolder(folder));
    return () => {
      current = false;
    };
  }, [source, folder, here]);
  const listed = useKept<Profile[]>(profilesKept(machine), () => source.profiles.list(machine), { lasting: true });
  const profiles = listed.value ?? NO_PROFILES;
  const looked = useRef<string | null>(null);
  useEffect(() => {
    if (!profiles.length || looked.current === machine) return;
    looked.current = machine;
    const settings = (each: string) => profiles.some((kept) => kept.directory === each);
    setFolder((now) =>
      settings(now) ? ((ui.get().folders[machine] ?? []).find((each) => !settings(each)) ?? '~') : now,
    );
  }, [machine, profiles]);
  const [starting, setStarting] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const apart = started.apart && repository !== null;
  const ready = Boolean(folder.trim()) && !starting;

  const start = (line: string) => {
    if (!ready) return;
    setStarting(true);
    source
      .createAgent({
        task: '',
        name: null,
        runtime: TERMINAL_RUNTIME,
        machine,
        folder: tidyFolder(folder),
        worktree: apart ? { base: 'current', branch: '', finish: started.finish, method: started.method } : false,
        command: commandFor(line),
      })
      .then(
        (agent) => {
          done?.();
          go({ screen: 'agent', agent });
        },
        (problem: unknown) => {
          setStarting(false);
          toast(problem instanceof Error ? problem.message : "The agent couldn't be started.");
        },
      );
  };

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length]?.focus();
  };

  return (
    <div className="starter">
      <div className="starter-where">
        <FolderField
          id={`${id}-folder`}
          value={folder}
          onChange={setFolder}
          used={(folders[machine] ?? []).filter((each) => !profiles.some((kept) => kept.directory === each))}
          choose={here}
          machine={machine}
        />
        {reached.length > 1 ? (
          <Picker
            label="Machine"
            value={machine}
            icon="machines"
            options={reached.map((each) => ({
              id: each.id,
              name: each.name,
              ...(each.host ? { note: each.host } : {}),
            }))}
            onPick={pickMachine}
          />
        ) : null}
        {repository !== null ? (
          <button
            type="button"
            className={cx('chip pick', started.apart && 'on')}
            aria-pressed={started.apart}
            data-tip={
              started.apart
                ? `Its own worktree: a copy on a branch of its own, so ${repository} stays as it is until you land it`
                : 'It works in your folder directly, on the branch checked out there'
            }
            onClick={() => rememberStart({ ...started, apart: !started.apart })}
          >
            <Icon name="worktree" size="sm" />
            Worktree
          </button>
        ) : null}
      </div>
      <div className="starter-list" role="menu" aria-label="What it runs" ref={list} onKeyDown={move}>
        {kinds.map((kind) => (
          <button
            type="button"
            className="mi"
            role="menuitem"
            key={kind.id}
            disabled={!ready}
            onClick={() => start(kind.command)}
          >
            <Icon name="terminal" />
            <span className="grow">
              <b>{kindName(kind)}</b>
              <small className="mono clip">{kind.command.trim()}</small>
            </span>
          </button>
        ))}
        <button type="button" className="mi" role="menuitem" disabled={!ready} onClick={() => start(OWN_SHELL)}>
          <Icon name="terminal" />
          <span className="grow">
            <b>Terminal</b>
            <small>A shell, to run any command yourself</small>
          </span>
        </button>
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
          <span className="grow">
            <b>Add an agent…</b>
          </span>
        </button>
      </div>
    </div>
  );
}
