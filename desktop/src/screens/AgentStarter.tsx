import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { homeMachine } from '../engine/client.ts';
import { Icon, IconButton } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { agentKinds, kindName, startable } from '../model/agent-kinds.ts';
import { useKept } from '../model/kept.ts';
import { type Profile, profilesKept } from '../model/profiles.ts';
import type { RepositoryNamed } from '../model/repositories.ts';
import { type FolderSandbox, levelFor, type SandboxLevel } from '../model/sandbox.ts';
import { useStore } from '../model/store.ts';
import { go, rememberStart, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';
import { showSettings } from './Settings.tsx';
import { SeveralRepositories } from './SeveralRepositories.tsx';
import { StarterSandbox } from './StarterSandbox.tsx';

const NO_PROFILES: Profile[] = [];
const TERMINAL_RUNTIME = 'terminal';
const OWN_SHELL = '';
const TYPED_FOR = 200;

export function AgentStarter({ id, done }: { id: string; done?: () => void }) {
  const source = useSource();
  const folders = useStore(ui, (state) => state.folders);
  const machines = useWorld((world) => world.machines);
  const reached = machines.filter((each) => each.state === 'ready');
  const [machine, setMachine] = useState(homeMachine);
  const here = machine === 'this';
  const kinds = startable(useStore(agentKinds, (state) => state));
  const [folder, setFolder] = useState(folders[machine]?.[0] ?? '~');
  const [several, setSeveral] = useState<RepositoryNamed[] | null>(null);
  const pickMachine = (next: string) => {
    setSeveral(null);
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
  const [sets, setSets] = useState<FolderSandbox | null>(null);
  const [chosen, setChosen] = useState<SandboxLevel | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: FolderSandbox | null) => {
      if (current) setSets(found);
    };
    const look = () => source.sandbox.folder(tidyFolder(folder) || '~/', machine).then(answer, () => answer(null));
    const wait = window.setTimeout(look, TYPED_FOR);
    return () => {
      current = false;
      window.clearTimeout(wait);
    };
  }, [source, folder, machine]);
  const unavailable = useKept(`sandbox-unavailable:${machine}`, () => source.sandbox.unavailable(machine));
  const level = levelFor(sets, chosen, several !== null);
  const stands = level === 'off' ? null : (unavailable.value ?? sets?.problem ?? null);
  const broken = level === 'off' && sets?.file ? sets.problem : null;
  const [starting, setStarting] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const apart = started.apart && repository !== null;
  const ready = Boolean(folder.trim()) && !starting && !stands && several?.length !== 0;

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
        ...(several ? { repositories: several } : {}),
        worktree:
          apart && !several ? { base: 'current', branch: '', finish: started.finish, method: started.method } : false,
        command: commandFor(line),
        ...(chosen || several ? { sandbox: level === 'off' ? false : level } : {}),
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
          onChange={(next) => {
            setFolder(next);
            setSeveral(null);
          }}
          used={(folders[machine] ?? []).filter((each) => !profiles.some((kept) => kept.directory === each))}
          choose={here}
          machine={machine}
        />
        {repository !== null ? (
          <IconButton
            small
            icon="workspace"
            label={several ? 'Only this folder' : 'Several repositories'}
            on={several !== null}
            aria-pressed={several !== null}
            onClick={() => setSeveral(several ? null : [{ folder: repository, access: 'rw' }])}
          />
        ) : null}
        {repository !== null && !several ? (
          <IconButton
            small
            icon="worktree"
            label={started.apart ? 'In a worktree of its own' : 'In the folder itself'}
            on={started.apart}
            aria-pressed={started.apart}
            onClick={() => rememberStart({ ...started, apart: !started.apart })}
          />
        ) : null}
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
      </div>
      {several ? (
        <SeveralRepositories
          id={id}
          folder={folder}
          machine={machine}
          used={folders[machine] ?? []}
          value={several}
          onChange={setSeveral}
        />
      ) : null}
      <StarterSandbox
        needed={several !== null}
        level={level}
        sets={sets}
        stands={stands ?? broken}
        here={here}
        pick={setChosen}
      />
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
    </div>
  );
}
