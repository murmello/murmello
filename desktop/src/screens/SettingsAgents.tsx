import { useState } from 'react';
import { homeMachine } from '../engine/client.ts';
import { Button, IconButton } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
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
import { useKept } from '../model/kept.ts';
import { type Profile, profileCommand, profilesKept } from '../model/profiles.ts';
import { useStore } from '../model/store.ts';
import { COMMAND_LENGTH, setWorkspaceCommand, workspaceCommand } from '../model/workspace-command.ts';
import { useSource } from '../world.tsx';

const NO_PROFILES: Profile[] = [];

function Kind({ kind, at, count, fresh }: { kind: AgentKind; at: number; count: number; fresh: boolean }) {
  const named = kindName(kind);
  return (
    <li>
      <div className="field kind-name">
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
      <div className="field kind-runs">
        <input
          type="text"
          spellCheck={false}
          autoCapitalize="off"
          maxLength={400}
          placeholder="Command"
          aria-label={`The command ${named} runs`}
          value={kind.command}
          onChange={(event) => changeKind(kind.id, { command: event.target.value })}
        />
      </div>
      <span className="kind-acts">
        <IconButton icon="up" small label="Move up" disabled={at === 0} onClick={() => moveKind(kind.id, -1)} />
        <IconButton
          icon="down"
          small
          label="Move down"
          disabled={at === count - 1}
          onClick={() => moveKind(kind.id, 1)}
        />
        <IconButton icon="x" small label={`Remove ${named}`} onClick={() => removeKind(kind.id)} />
      </span>
    </li>
  );
}

function ProfileRow({ profile, kinds }: { profile: Profile; kinds: AgentKind[] }) {
  const command = profileCommand(profile);
  const added = kinds.some((each) => each.command.trim() === command);
  return (
    <li>
      <span className="kind-name clip">{profile.name}</span>
      <span className="kind-runs">{command}</span>
      <IconButton
        icon="copy"
        small
        label="Copy the command"
        onClick={() => void navigator.clipboard.writeText(command).then(() => toast('Command copied.'))}
      />
      <Button
        kind="sec"
        small
        disabled={added || kinds.length >= MOST}
        onClick={() => addKind({ name: profile.name, command })}
      >
        {added ? 'Added' : 'Add'}
      </Button>
    </li>
  );
}

function WorkspaceRuns() {
  const kept = useStore(workspaceCommand, (state) => state);
  const [typed, setTyped] = useState(kept);
  return (
    <li>
      <span className="kind-name">Command</span>
      <div className="field kind-runs">
        <input
          type="text"
          spellCheck={false}
          autoCapitalize="off"
          maxLength={COMMAND_LENGTH}
          placeholder="Command"
          aria-label="The command the Workspace agent runs"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => {
            setWorkspaceCommand(typed);
            setTyped(workspaceCommand.get());
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </div>
    </li>
  );
}

export function AgentKinds() {
  const source = useSource();
  const kinds = useStore(agentKinds, (state) => state);
  const [fresh, setFresh] = useState<string | null>(null);
  const home = homeMachine();
  const listed = useKept<Profile[]>(profilesKept(home), () => source.profiles.list(home), { lasting: true });
  const profiles = (listed.value ?? NO_PROFILES).filter((each) => !each.workspace);
  return (
    <>
      <h6>Agents</h6>
      {kinds.length ? (
        <ul className="list rows form kinds">
          {kinds.map((kind, at) => (
            <Kind key={kind.id} kind={kind} at={at} count={kinds.length} fresh={fresh === kind.id} />
          ))}
        </ul>
      ) : null}
      <div className="kinds-foot">
        <Button kind="quiet" small icon="plus" disabled={kinds.length >= MOST} onClick={() => setFresh(addKind())}>
          Add an agent
        </Button>
      </div>
      {profiles.length ? (
        <>
          <h6>Profiles</h6>
          <ul className="list rows form kinds">
            {profiles.map((profile) => (
              <ProfileRow key={profile.id} profile={profile} kinds={kinds} />
            ))}
          </ul>
        </>
      ) : null}
      <h6>Workspace agent</h6>
      <ul className="list rows form kinds">
        <WorkspaceRuns />
      </ul>
    </>
  );
}
