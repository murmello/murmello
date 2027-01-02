import { useEffect, useRef, useState } from 'react';
import { homeMachine } from '../engine/client.ts';
import { IconButton } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { type Profile, profilesKept } from '../model/profiles.ts';
import type { RepositoryNamed } from '../model/repositories.ts';
import {
  type FolderSandbox,
  keepStarted,
  leastOf,
  levelFor,
  type SandboxLevel,
  startedWith,
} from '../model/sandbox.ts';
import { useStore } from '../model/store.ts';
import { go, rememberStart, startOn, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';
import { useLimits } from './limits.ts';
import { SeveralRepositories } from './SeveralRepositories.tsx';
import { StarterList } from './StarterList.tsx';
import { StarterSandbox } from './StarterSandbox.tsx';

const NO_PROFILES: Profile[] = [];
const TERMINAL_RUNTIME = 'terminal';
const TYPED_FOR = 200;
const HOME = /^~?\/?$/;
const CLOUD_HOME = /^\/home\/murmello\//;

export function AgentStarter({ id, done }: { id: string; done?: () => void }) {
  const source = useSource();
  const folders = useStore(ui, (state) => state.folders);
  const machines = useWorld((world) => world.machines).filter((each) => !each.guest);
  const reached = machines.filter((each) => each.state === 'ready');
  const [machine, setMachine] = useState(() => startOn.get() ?? homeMachine());
  const here = machine === 'this';
  const [folder, setFolder] = useState(folders[machine]?.[0] ?? '~');
  const [several, setSeveral] = useState<RepositoryNamed[] | null>(null);
  const pickMachine = (next: string) => {
    setSeveral(null);
    setChosen(null);
    setMachine(next);
    setFolder(folders[next]?.[0] ?? '~');
  };
  const first = machines.some((each) => each.id === machine) ? null : homeMachine();
  const later = first !== null && first !== machine && reached.some((each) => each.id === first) ? first : null;
  useEffect(() => {
    if (!later) return;
    setSeveral(null);
    setMachine(later);
    setFolder(ui.get().folders[later]?.[0] ?? '~');
  }, [later]);
  const listed = useKept<Profile[]>(profilesKept(machine), () => source.profiles.list(machine), { lasting: true });
  const profiles = listed.value ?? NO_PROFILES;
  const [kept, setKept] = useState<{ machine: string; folders: string[] }>({ machine, folders: [] });
  useEffect(() => {
    if (here) return;
    let current = true;
    source.repositories.sets('~/', machine).then(
      ({ sets }) => {
        if (!current) return;
        const all = sets.filter((each) => !each.shared).flatMap((each) => each.repositories);
        const order = [...all.filter((each) => each.access === 'rw'), ...all.filter((each) => each.access === 'ro')];
        const found = [...new Set(order.flatMap((each) => each.folder?.replace(CLOUD_HOME, '~/') ?? []))];
        setKept({ machine, folders: found });
        const [first] = found;
        if (first && !ui.get().folders[machine]?.length) setFolder((now) => (now.trim() === '~' ? first : now));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [source, machine, here]);
  const plain = (each: string) => !profiles.some((one) => one.directory === each);
  const used = (folders[machine] ?? []).filter(plain);
  const held = kept.machine === machine ? kept.folders.filter(plain) : [];
  const started = useStore(ui, (state) => state.started);
  const [repository, setRepository] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: string | null) => {
      if (current) setRepository(found);
    };
    if (here) source.repository(tidyFolder(folder)).then(answer, () => answer(null));
    else answer(HOME.test(folder.trim()) ? null : tidyFolder(folder));
    return () => {
      current = false;
    };
  }, [source, folder, here]);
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
  const [setsRead, setSetsRead] = useState<{ of: string; whole: boolean } | null>(null);
  const asked = `${machine}:${folder}`;
  const [chosen, setChosen] = useState<SandboxLevel | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: FolderSandbox | null) => {
      if (!current) return;
      setSets(found);
      setSetsRead({ of: `${machine}:${folder}`, whole: found !== null });
    };
    const look = () => source.sandbox.folder(tidyFolder(folder) || '~/', machine).then(answer, () => answer(null));
    const wait = window.setTimeout(look, TYPED_FOR);
    return () => {
      current = false;
      window.clearTimeout(wait);
    };
  }, [source, folder, machine]);
  const unavailable = useKept(`sandbox-unavailable:${machine}`, () => source.sandbox.unavailable(machine));
  const { limits, whose, known } = useLimits(machine);
  const least = leastOf(limits);
  const usual = startedWith(machine, sets);
  const remembered = usual !== null && (usual !== 'off' || setsRead?.whole === true);
  const level = levelFor(sets, chosen ?? usual, several !== null, least);
  const stands = level === 'off' ? null : (unavailable.value ?? sets?.problem ?? null);
  const broken = level === 'off' && sets?.file ? sets.problem : null;
  const [starting, setStarting] = useState(false);

  const apart = started.apart && repository !== null;
  const ready =
    Boolean(folder.trim()) && known && setsRead?.of === asked && !starting && !stands && several?.length !== 0;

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
        ...(chosen || remembered || several || least !== 'off' ? { sandbox: level === 'off' ? false : level } : {}),
      })
      .then(
        (agent) => {
          if (chosen) keepStarted(machine, chosen);
          done?.();
          go({ screen: 'agent', agent });
        },
        (problem: unknown) => {
          setStarting(false);
          toast(problem instanceof Error ? problem.message : "The agent couldn't be started.");
        },
      );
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
          used={used}
          kept={held}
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
          used={[...new Set([...used, ...held])]}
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
        limits={limits}
        whose={whose}
        pick={setChosen}
      />
      <StarterList machine={machine} ready={ready} start={start} done={done} />
    </div>
  );
}
