import { Picker } from '../lib/Picker.tsx';
import {
  type FolderSandbox,
  isSandboxLevel,
  levelsOffered,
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
  pick,
}: {
  needed: boolean;
  level: SandboxLevel;
  sets: FolderSandbox | null;
  stands: string | null;
  here: boolean;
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
        options={levelsOffered(sets, needed)}
        onPick={(next) => isSandboxLevel(next) && pick(next)}
      />
      {stands ? (
        <p className="warn" role="status">
          {stands}
        </p>
      ) : null}
      {named ? <p>Its repository sets “{named.name}”.</p> : null}
      {on && sets?.asks ? (
        <>
          <RepositoryRequest asks={sets.asks} />
          <p>{waitsWords(sets.asks, here)}</p>
        </>
      ) : null}
    </div>
  );
}
