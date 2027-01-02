import { useState } from 'react';
import { placeOfAgent } from '../engine/client.ts';
import { Button, Empty, Icon } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { webPage } from '../lib/web.ts';
import { runnerWords } from '../model/runners.ts';
import type { Machine } from '../model/types.ts';
import { useWorld } from '../world.tsx';

const sleeps = 'It sleeps while nothing runs, and keeps everything.';

function Wake({ machine }: { machine: Machine }) {
  const [waking, setWaking] = useState(false);
  const wake = () => {
    const asked = webPage()?.machines.wake(machine.id);
    if (!asked) return;
    setWaking(true);
    asked.catch((error) => toast(runnerWords(error))).finally(() => setWaking(false));
  };
  return (
    <Button kind="sec" small disabled={waking} onClick={wake}>
      {waking ? 'Waking…' : 'Wake'}
    </Button>
  );
}

export function AsleepNote({ machine }: { machine: Machine }) {
  if (machine.state !== 'asleep') return null;
  return (
    <div className="row-gap machine-note">
      <span className="grow">{machine.problem ?? sleeps}</span>
      <Wake machine={machine} />
    </div>
  );
}

const UNSHARED = 'This session is no longer shared with you';
const UNSHARED_WHY = 'Its owner stopped sharing it, or deleted it.';

export const retry = (machine: Machine) =>
  machine.kind === 'cloud' ? webPage()?.machines.retry(machine.id) : void shell()?.machines.retry(machine.id);

export function AwayBanner({ machine: id }: { machine: string }) {
  const machine = useWorld((world) => world.machines.find((each) => each.id === id));
  if (!machine || machine.state === 'ready') return null;
  if (machine.unshared)
    return (
      <div className="banner" role="status">
        <Icon name="eye" />
        <div className="grow">
          <span>{UNSHARED}.</span>
          <small>{UNSHARED_WHY} This is how it was.</small>
        </div>
      </div>
    );
  const asleep = machine.state === 'asleep';
  return (
    <div className="banner" role="status">
      <Icon name={asleep ? 'pause' : 'machines'} />
      <div className="grow">
        <span>{asleep ? `${machine.name} is asleep.` : `${machine.name} can’t be reached.`}</span>
        <small>
          {asleep
            ? (machine.problem ?? 'This is how it was. Wake it to go on.')
            : `${machine.problem ?? 'Connecting again…'} This is how it was. Typing is off until it is back.`}
        </small>
      </div>
      {asleep ? (
        <Wake machine={machine} />
      ) : machine.kind === 'this' ? null : (
        <Button kind="sec" small onClick={() => retry(machine)}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function useAway(agent: string): Machine[] {
  const machines = useWorld((world) => world.machines);
  const place = placeOfAgent(agent);
  return machines.filter((each) => each.state !== 'ready' && (place === null || each.id === place));
}

export function Away({ machines }: { machines: Machine[] }) {
  const [only] = machines;
  if (machines.length === 1 && only?.unshared)
    return (
      <section className="isle grow away-session" aria-label="No longer shared">
        <Empty icon="eye" title={UNSHARED}>
          {UNSHARED_WHY}
        </Empty>
      </section>
    );
  const asleep = machines.length === 1 && only?.state === 'asleep';
  return (
    <section className="isle grow away-session" aria-label="Not here now">
      <div className="empty">
        <span className="tile">
          <Icon name={asleep ? 'pause' : 'machines'} size="lg" />
        </span>
        <h3>{asleep ? `${only.name} is asleep` : 'This agent can’t be shown now'}</h3>
        <p>{asleep ? 'Wake it to open this agent. Everything is as you left it.' : 'Its machine isn’t reached.'}</p>
        <ul className="list">
          {machines.map((machine) => (
            <li key={machine.id}>
              <span className="grow">
                <b>{machine.name}</b>
                <small>{machine.problem ?? (machine.state === 'asleep' ? sleeps : 'Connecting')}</small>
              </span>
              {machine.state === 'asleep' ? <Wake machine={machine} /> : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
