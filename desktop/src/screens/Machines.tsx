import type { RemoteLevel } from '@murmello/client';
import { type KeyboardEvent, useState } from 'react';
import { engineOf } from '../engine/client.ts';
import { Button, Face, Icon, State, type Tone } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import type { Machine } from '../model/types.ts';
import { go, openAddMachine, openPairPhone } from '../model/ui.ts';
import { errorWords } from '../model/words.ts';
import { useWorld } from '../world.tsx';

const stateWords: Record<Machine['state'], string> = {
  ready: 'Connected',
  connecting: 'Connecting',
  failed: 'Not reached',
};
const stateTones: Record<Machine['state'], Tone> = { ready: 'idle', connecting: 'working', failed: 'off' };

/** What the shell said of a change asked of a machine: whether it was done; a refusal is said in words. */
export async function asked(work: Promise<{ done: unknown } | { failed: string }> | undefined): Promise<boolean> {
  const outcome = await work;
  if (outcome && 'failed' in outcome) {
    toast(errorWords(outcome.failed));
    return false;
  }
  return Boolean(outcome);
}

/** A machine's name, renamed in place: Return keeps the new one, Escape the old. */
function Name({ machine, editing, done }: { machine: Machine; editing: boolean; done: () => void }) {
  const [typed, setTyped] = useState(machine.name);
  if (!editing) return <h2 className="clip">{machine.name}</h2>;
  const keep = () => {
    if (typed.trim() === machine.name || !typed.trim()) return done();
    void asked(shell()?.machines.rename(machine.id, typed)).then(done);
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') keep();
    if (event.key === 'Escape') done();
  };
  return (
    <div className="field sm">
      <input
        type="text"
        // biome-ignore lint/a11y/noAutofocus: renaming was asked for: the keyboard goes where the name is typed
        autoFocus
        aria-label={`A new name for ${machine.name}`}
        value={typed}
        maxLength={60}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={key}
        onBlur={keep}
      />
    </div>
  );
}

/** What each level lets the person's other computers do on a machine, in words. Each holds the one before it. */
const remoteLevels: { id: RemoteLevel; name: string; note: string }[] = [
  { id: 'off', name: 'Off', note: 'Your other computers can’t reach its agents' },
  {
    id: 'view',
    name: 'View only',
    note: 'See its agents, their conversations, files and changes. No terminals or previews',
  },
  {
    id: 'control',
    name: 'Control',
    note: 'Also message, steer, stop and answer them; change their files and git; use their terminals and previews',
  },
  { id: 'full', name: 'Full access', note: 'Also make, start, fork and end agents there' },
];

/** What the person's other computers may do on a machine, read from its engine. Only that machine sets it: this
 *  computer's card has the picker, another's says its level. */
export function RemoteAccess({ machine }: { machine: Machine }) {
  const ready = machine.state === 'ready';
  const here = machine.kind === 'this';
  // As last read at once, and read again behind it while the machine is reached.
  const { value, change: setLevel } = useKept<RemoteLevel>(
    ready ? `remote-access\n${machine.id}` : null,
    () => engineOf(machine.id)?.remoteAccess() ?? Promise.reject(new Error('The engine isn’t reached.')),
    { lasting: true },
  );
  const level = value ?? null;
  if (!ready || !level) return <>—</>;
  if (!here) {
    const named = remoteLevels.find((each) => each.id === level)?.name ?? level;
    return <>{`${named}, set on ${machine.name}`}</>;
  }
  const pick = (id: string) => {
    const was = level;
    setLevel(id as RemoteLevel);
    engineOf(machine.id)
      ?.setRemoteAccess(id as RemoteLevel)
      .catch(() => {
        setLevel(was);
        toast('What your other computers may do here couldn’t be changed.');
      });
  };
  return (
    <Picker
      label={`What your other computers may do on ${machine.name}`}
      value={level}
      options={remoteLevels}
      onPick={pick}
    />
  );
}

/** One machine: its name, how it is reached, its engine, and the agents it runs. */
function MachineCard({ machine }: { machine: Machine }) {
  const all = useWorld((world) => world.agents);
  const agents = all.filter((agent) => agent.machine === machine.id);
  const runtimes = useWorld((world) => world.runtimes);
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const here = machine.kind === 'this';
  const pick = (what: string) => {
    if (what === 'rename') setRenaming(true);
    if (what === 'retry') void shell()?.machines.retry(machine.id);
    if (what === 'remove') setRemoving(true);
  };
  return (
    <section className="isle pad" aria-label={machine.name}>
      <header className="ch">
        <span className="tile">
          <Icon name={here ? 'mac' : 'machines'} size="lg" />
        </span>
        <div className="grow">
          <Name machine={machine} editing={renaming} done={() => setRenaming(false)} />
          <small className="clip">{here ? 'Where this window runs' : `Over SSH, as ${machine.host}`}</small>
        </div>
        <State tone={stateTones[machine.state]}>{stateWords[machine.state]}</State>
        <Picker
          look="icon"
          label={`More for ${machine.name}`}
          value={null}
          onPick={pick}
          options={[
            { id: 'rename', name: 'Rename', icon: 'edit' },
            ...(here
              ? []
              : [
                  { id: 'retry', name: 'Connect again', icon: 'reload' },
                  { id: 'remove', name: 'Remove', note: 'Its agents run on there', icon: 'x' },
                ]),
          ]}
        />
      </header>
      {removing ? (
        <div className="row-gap machine-note">
          <span className="grow">{`Remove ${machine.name}? Its engine and agents run on there; you can add it again.`}</span>
          <Button kind="quiet" small onClick={() => setRemoving(false)}>
            Keep it
          </Button>
          <Button kind="sec" small className="danger" onClick={() => void asked(shell()?.machines.remove(machine.id))}>
            Remove
          </Button>
        </div>
      ) : null}
      {machine.problem && machine.state !== 'ready' ? (
        <div className="row-gap machine-note bad">
          <span className="grow">{machine.problem}</span>
          {here ? null : (
            <Button kind="quiet" small onClick={() => void shell()?.machines.retry(machine.id)}>
              Try again
            </Button>
          )}
        </div>
      ) : null}
      {machine.missing.length ? (
        <p className="machine-note">
          {`Its agents need ${machine.missing.join(' and ')}, which ${machine.missing.length > 1 ? 'aren’t' : 'isn’t'} installed there.`}
        </p>
      ) : null}
      <dl className="kv">
        <dt>Engine</dt>
        <dd>{machine.version ?? (machine.state === 'ready' ? 'Running' : '—')}</dd>
        {here
          ? runtimes.map((runtime) => (
              <div key={runtime.type} style={{ display: 'contents' }}>
                <dt>{runtime.name}</dt>
                <dd>
                  {runtime.installed === null
                    ? 'Not installed'
                    : runtime.usable
                      ? runtime.installed
                      : `${runtime.installed}, a version Murmello doesn’t drive`}
                </dd>
              </div>
            ))
          : null}
        <dt>Your other computers</dt>
        <dd>
          <RemoteAccess machine={machine} />
        </dd>
      </dl>
      <h6>Agents here</h6>
      <ul className="list machine-agents" aria-label={`Agents on ${machine.name}`}>
        {agents.length ? (
          agents.map((agent) => (
            <li key={agent.id}>
              <button type="button" className="who" onClick={() => go({ screen: 'agent', agent: agent.id })}>
                <Face tint={agent.face} status={agent.status} agent={agent.id} />
                <span className="grow clip">{agent.name}</span>
              </button>
            </li>
          ))
        ) : (
          <li className="quiet">No agent runs here.</li>
        )}
      </ul>
    </section>
  );
}

/** Machines: this one and those reached over SSH, each with its engine and the agents it runs. */
export function Machines() {
  const machines = useWorld((world) => world.machines);
  return (
    <div className="isles">
      <section className="isle machines" aria-label="Machines">
        <header className="ih under-corner">
          <h2>Machines</h2>
          <span className="chip">One engine on each</span>
          <span className="grow" />
          {shell() && shell()?.platform !== 'win32' ? (
            <Button kind="sec" small icon="phone" onClick={openPairPhone}>
              Pair iPhone
            </Button>
          ) : null}
          <Button kind="sec" small icon="plus" onClick={openAddMachine}>
            Add machine
          </Button>
        </header>
        <div className="cbody">
          <div className="grid3">
            {machines.map((machine) => (
              <MachineCard machine={machine} key={machine.id} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
