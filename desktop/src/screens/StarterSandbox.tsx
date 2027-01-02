import { Picker } from '../lib/Picker.tsx';
import type { Limits } from '../model/cloud.ts';
import {
  type FolderSandbox,
  isSandboxLevel,
  leastOf,
  levelsOffered,
  limitWords,
  type SandboxLevel,
  sandboxLevels,
  waitsWords,
} from '../model/sandbox.ts';
import { RepositoryRequest } from '../utility/RepositoryRequest.tsx';

export function StarterSandbox({
  needed,
  level,
  sets,
  stands,
  here,
  limits,
  whose,
  pick,
}: {
  needed: boolean;
  level: SandboxLevel;
  sets: FolderSandbox | null;
  stands: string | null;
  here: boolean;
  limits: Limits | null;
  whose: string;
  pick: (level: SandboxLevel) => void;
}) {
  const on = level !== 'off';
  const named = sandboxLevels.find((each) => each.id === sets?.profile);
  return (
    <div className="starter-sandbox">
      <Picker
        label="Sandbox"
        value={level}
        icon="lock"
        options={levelsOffered(sets, needed, leastOf(limits), whose)}
        onPick={(next) => isSandboxLevel(next) && pick(next)}
      />
      {stands ? (
        <p className="warn" role="status">
          {stands}
        </p>
      ) : null}
      {(limits ? limitWords(limits, whose, level) : []).map((words) => (
        <p key={words}>{words}</p>
      ))}
      {named ? <p>Its repository sets “{named.name}”.</p> : null}
      {on && sets?.asks ? (
        <>
          <RepositoryRequest asks={sets.asks} />
          <p>{waitsWords(sets.asks, here, limits?.ceiling?.setup === false ? whose : null)}</p>
        </>
      ) : null}
    </div>
  );
}
