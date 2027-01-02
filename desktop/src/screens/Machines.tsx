import type { RemoteLevel } from '@murmello/client';
import { type KeyboardEvent, useState } from 'react';
import { engineOf } from '../engine/client.ts';
import { AgentMark, Button, Icon, State, shownStatus, type Tone } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { webPage } from '../lib/web.ts';
import { agentKinds } from '../model/agent-kinds.ts';
import { nowWords, programOf, repositoriesWords } from '../model/fleet.ts';
import { useKept } from '../model/kept.ts';
import { createStore, useStore } from '../model/store.ts';
import type { Machine } from '../model/types.ts';
import { go, openAddMachine, openNewAgent, openPairPhone, ui } from '../model/ui.ts';
import { errorWords } from '../model/words.ts';
import { useWorld } from '../world.tsx';
import { Ask } from './Ask.tsx';
import { AsleepNote } from './Asleep.tsx';

export const stateWords: Record<Machine['state'], string> = {
  ready: 'Connected',
  connecting: 'Connecting',
  failed: 'Not reached',
  asleep: 'Asleep',
};
export const stateTones: Record<Machine['state'], Tone> = {
  ready: 'idle',
  connecting: 'working',
  failed: 'off',
  asleep: 'off',
};

export async function asked(work: Promise<{ done: unknown } | { failed: string }> | undefined): Promise<boolean> {
  const outcome = await work;
  if (outcome && 'failed' in outcome) {
    toast(errorWords(outcome.failed));
    return false;
  }
  return Boolean(outcome);
}

const signingIn = createStore<string | null>(null);

async function copyKey(machine: Machine): Promise<void> {
  const key = await shell()?.machines.key();
  if (!key || 'failed' in key) return void toast(errorWords(key?.failed ?? 'machine_key_failed'));
  await navigator.clipboard.writeText(key.done).then(
    () => toast(`Copied. Add it as a line of ~/.ssh/authorized_keys on ${machine.host}, then try again.`, 7000),
    () => toast('The key couldn’t be copied.'),
  );
}

function UpdateEngine({ machine }: { machine: Machine }) {
  const [busy, setBusy] = useState(false);
  const update = () => {
    setBusy(true);
    void asked(shell()?.machines.updateEngine(machine.id)).finally(() => setBusy(false));
  };
  return (
    <Button kind="sec" small disabled={busy} onClick={update}>
      {busy ? 'Updating…' : 'Update its engine'}
    </Button>
  );
}

function SignIn({ machine }: { machine: Machine }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const close = () => signingIn.set(null);
  const signIn = () => {
    if (!typed || busy) return;
    setBusy(true);
    setRefused(null);
    const asked = shell()?.machines.signIn(machine.id, typed) ?? Promise.resolve({ failed: 'machine_sign_in_failed' });
    void asked.then((outcome) => {
      setBusy(false);
      setTyped('');
      if ('failed' in outcome) return setRefused(errorWords(outcome.failed));
      close();
      toast(`${machine.name} knows this computer now. Connecting.`);
    });
  };
  return (
    <Ask
      title={`Sign in to ${machine.name}`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            Cancel
          </Button>
          <Button
            kind="sec"
            className={!typed || busy ? 'off' : undefined}
            aria-disabled={!typed || busy}
            onClick={signIn}
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </>
      }
    >
      <p className="lede">
        {`Type your password on ${machine.host}. It is used once, to add this computer’s key there, and isn’t kept. From then on the key is enough.`}
      </p>
      <div className="field ask-field">
        <input
          type="password"
          // biome-ignore lint/a11y/noAutofocus: the question was opened to type the password: the keyboard goes there
          autoFocus
          autoComplete="off"
          aria-label={`Your password on ${machine.host}`}
          placeholder="Password"
          value={typed}
          disabled={busy}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) signIn();
          }}
        />
      </div>
      {refused ? <p className="lede warn">{refused}</p> : null}
    </Ask>
  );
}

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

export const remoteLevels: { id: RemoteLevel; name: string; note: string }[] = [
  { id: 'off', name: 'Off', note: 'Your other computers can’t reach its agents' },
  {
    id: 'view',
    name: 'View only',
    note: 'See its agents, their conversations, files and changes, and watch their terminals. No typing, shells or previews',
  },
  {
    id: 'control',
    name: 'Control',
    note: 'Also message, steer, stop and answer them; change their files and git; use their terminals and previews',
  },
  { id: 'full', name: 'Full access', note: 'Also make, start, fork and end agents there' },
];

export function RemoteAccess({ machine }: { machine: Machine }) {
  const ready = machine.state === 'ready';
  const here = machine.kind === 'this';
  const { value, change: setLevel } = useKept<RemoteLevel>(
    ready ? `remote-access\n${machine.id}` : null,
    () => engineOf(machine.id)?.remoteAccess() ?? Promise.reject(new Error('The engine isn’t reached.')),
    { lasting: true },
  );
  const level = value ?? null;
  if (!ready || !level) return <>Not known yet</>;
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

const placeWords = (machine: Machine) =>
  machine.kind === 'this'
    ? 'Where this window runs'
    : machine.kind === 'cloud'
      ? `Connected through ${location.host}`
      : `Over SSH, as ${machine.host}`;

const retry = (machine: Machine) =>
  machine.kind === 'cloud' ? webPage()?.machines.retry(machine.id) : void shell()?.machines.retry(machine.id);

function removeMachine(machine: Machine): void {
  if (machine.kind !== 'cloud') return void asked(shell()?.machines.remove(machine.id));
  webPage()
    ?.machines.remove(machine.id)
    .catch(() => toast(`${machine.name} couldn’t be removed.`));
}

function MachineCard({ machine }: { machine: Machine }) {
  const all = useWorld((world) => world.agents);
  const agents = all.filter((agent) => agent.machine === machine.id);
  const runtimes = useWorld((world) => world.runtimes);
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const kinds = useStore(agentKinds, (state) => state);
  const unseen = useStore(ui, (state) => state.unseen);
  const ready = machine.state === 'ready';
  const here = machine.kind === 'this';
  const cloud = machine.kind === 'cloud';
  const pick = (what: string) => {
    if (what === 'rename') setRenaming(true);
    if (what === 'retry') retry(machine);
    if (what === 'key') void copyKey(machine);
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
          <small className="clip">{machine.team ? `Belongs to ${machine.team}` : placeWords(machine)}</small>
        </div>
        <State tone={stateTones[machine.state]}>{stateWords[machine.state]}</State>
        <Picker
          look="icon"
          label={`More for ${machine.name}`}
          value={null}
          onPick={pick}
          options={[
            ...(cloud ? [] : [{ id: 'rename', name: 'Rename', icon: 'edit' }]),
            ...(here
              ? []
              : [
                  { id: 'retry', name: 'Connect again', icon: 'reload' },
                  ...(cloud
                    ? []
                    : [
                        {
                          id: 'key',
                          name: 'Copy this computer’s key',
                          note: 'To add to its authorized_keys by hand',
                          icon: 'copy',
                        },
                      ]),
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
          <Button kind="sec" small className="danger" onClick={() => removeMachine(machine)}>
            Remove
          </Button>
        </div>
      ) : null}
      <AsleepNote machine={machine} />
      {machine.note ? (
        <div className="row-gap machine-note">
          <span className="grow">{machine.note}</span>
        </div>
      ) : null}
      {machine.problem && machine.state !== 'ready' && machine.state !== 'asleep' ? (
        <div className="row-gap machine-note bad">
          <span className="grow">{machine.problem}</span>
          {machine.needs === 'password' ? (
            <Button kind="sec" small onClick={() => signingIn.set(machine.id)}>
              Sign in…
            </Button>
          ) : null}
          {machine.needs === 'key' ? (
            <Button kind="sec" small onClick={() => void copyKey(machine)}>
              Copy the key
            </Button>
          ) : null}
          {machine.needs === 'engine' ? <UpdateEngine machine={machine} /> : null}
          {here ? null : (
            <Button kind="quiet" small onClick={() => retry(machine)}>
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
      <div className="machine-head">
        <h6>{agents.length ? `Agents here, ${agents.length}` : 'Agents here'}</h6>
        {ready ? (
          <Button kind="quiet" small icon="plus" onClick={() => openNewAgent(null, machine.id)}>
            New agent here
          </Button>
        ) : null}
      </div>
      <ul className="list machine-agents" aria-label={`Agents on ${machine.name}`}>
        {agents.length ? (
          agents.map((agent) => (
            <li key={agent.id}>
              <button type="button" className="who two" onClick={() => go({ screen: 'agent', agent: agent.id })}>
                <AgentMark status={agent.status} agent={agent.id} why={agent.failure} />
                <span className="grow">
                  <b>{agent.name}</b>
                  <small>{`${programOf(agent, kinds)} · ${repositoriesWords(agent)}`}</small>
                </span>
                <small className="now">{nowWords(agent, shownStatus(agent.status, unseen.includes(agent.id)))}</small>
              </button>
            </li>
          ))
        ) : (
          <li className="quiet">
            {ready
              ? 'Nothing runs here.'
              : machine.state === 'asleep'
                ? 'What is here shows once it is awake.'
                : 'What runs here shows once it is reached.'}
          </li>
        )}
      </ul>
      {ready ? (
        <dl className="kv machine-facts">
          <dt>Engine</dt>
          <dd>{machine.version ?? 'Running'}</dd>
          {here
            ? runtimes
                .filter((runtime) => runtime.installed !== null)
                .map((runtime) => (
                  <div key={runtime.type} style={{ display: 'contents' }}>
                    <dt>{runtime.name}</dt>
                    <dd>
                      {runtime.usable ? runtime.installed : `${runtime.installed}, a version Murmello doesn’t drive`}
                    </dd>
                  </div>
                ))
            : null}
          <dt>Remote access</dt>
          <dd>
            <RemoteAccess machine={machine} />
          </dd>
        </dl>
      ) : null}
    </section>
  );
}

export function Machines() {
  const machines = useWorld((world) => world.machines).filter((each) => !each.guest);
  const asking = useStore(signingIn, (state) => state);
  const signing = machines.find((machine) => machine.id === asking && machine.kind === 'ssh');
  return (
    <div className="isles">
      {signing ? <SignIn machine={signing} key={signing.id} /> : null}
      <section className="isle machines" aria-label="Machines">
        <header className="ih under-corner">
          <h2>Machines</h2>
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
