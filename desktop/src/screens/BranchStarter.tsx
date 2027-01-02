import { useState } from 'react';
import { Icon, IconButton } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { leastOf, levelFor, type SandboxLevel } from '../model/sandbox.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { go, startFrom, ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { useLimits } from './limits.ts';
import { StarterList } from './StarterList.tsx';
import { StarterSandbox } from './StarterSandbox.tsx';

export function BranchStarter({ from, done }: { from: Agent; done: (() => void) | undefined }) {
  const source = useSource();
  const { finish, method } = useStore(ui, (state) => state.started);
  const several = !!from.mounts;
  const here = from.machine === 'this';
  const seen = useWorld((world) => world.workspaces[from.id]?.repository !== null);
  const found = useKept(`repository:${from.machine}:${from.place}`, () =>
    here ? source.repository(from.place) : Promise.resolve(from.place),
  );
  const inGit = several || (seen && found.value !== null);
  const folder = useKept(`sandbox-sets:${from.machine}:${from.place}`, () =>
    source.sandbox.folder(from.place, from.machine),
  );
  const below = useKept(`sandbox:${from.id}`, () => source.sandbox.read(from.id));
  const unavailable = useKept(`sandbox-unavailable:${from.machine}`, () => source.sandbox.unavailable(from.machine));
  const [chosen, setChosen] = useState<SandboxLevel | null>(null);
  const [starting, setStarting] = useState(false);
  const sets = folder.value ?? null;
  const confined = below.value?.confinement;
  const usual = confined?.on ? (confined.profile ?? 'standard') : null;
  const { limits, whose, known } = useLimits(from.machine);
  const least = leastOf(limits);
  const level = levelFor(sets, chosen ?? usual, several, least);
  const stands = level === 'off' ? null : (unavailable.value ?? sets?.problem ?? null);
  const ready = inGit && known && !starting && !stands;

  const start = (line: string) => {
    if (!ready) return;
    setStarting(true);
    source
      .createAgent({
        task: '',
        name: null,
        runtime: 'terminal',
        machine: from.machine,
        folder: from.folder,
        forgetFolder: true,
        stackedOn: from.id,
        worktree: several ? false : { base: 'current', branch: '', finish, method },
        command: commandFor(line),
        ...(chosen || least !== 'off' || (folder.value && below.value)
          ? { sandbox: level === 'off' ? false : level }
          : {}),
      })
      .then(
        (agent) => {
          done?.();
          go({ screen: 'agent', agent });
        },
        (problem: unknown) => {
          setStarting(false);
          toast(problem instanceof Error ? problem.message : 'The agent couldn’t be started.');
        },
      );
  };

  return (
    <div className="starter">
      <div className="starter-from">
        <Icon name="branch" />
        <div className="grow">
          <b className="clip">{`From ${from.name}`}</b>
          {from.branch ? <small className="mono clip">{from.branch}</small> : null}
        </div>
        <IconButton icon="x" small label="Start from a folder instead" onClick={() => startFrom.set(null)} />
        <p>
          {!inGit
            ? 'Its folder isn’t in a git repository, so there is no work to branch from.'
            : several
              ? 'Starts from its work as it is now, uncommitted changes included, with copies of its own of the same repositories. That agent’s stay as they are.'
              : 'Starts from its work as it is now, uncommitted changes included, on a branch and in a worktree of its own. That agent’s files and branch stay as they are.'}
        </p>
      </div>
      <StarterSandbox
        needed={several}
        level={level}
        sets={sets}
        stands={stands}
        here={here}
        limits={limits}
        whose={whose}
        pick={setChosen}
      />
      <StarterList machine={from.machine} ready={ready} start={start} done={done} />
    </div>
  );
}
