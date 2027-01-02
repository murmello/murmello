import { useState } from 'react';
import { EngineError } from '../engine/client.ts';
import { Button } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { countOf, type StopAt, startedLive, stopsAt } from '../model/leads.ts';
import type { Agent } from '../model/types.ts';
import { Ask } from '../screens/Ask.tsx';
import { useSource, useWorld } from '../world.tsx';

interface Missed {
  at: StopAt;
  name: string;
  why: string;
}

export function StopAll({ agent, close }: { agent: Agent; close: () => void }) {
  const source = useSource().leads;
  const world = useWorld((now) => now);
  const { machines } = world;
  const live = startedLive(world, agent);
  const [asked] = useState({ count: live.length, on: new Set(live.map((each) => each.machine)).size });
  const [stopping, setStopping] = useState(false);
  const [stopped, setStopped] = useState(0);
  const [missed, setMissed] = useState<Missed[] | null>(null);
  const nameOf = (id: string) => machines.find((each) => each.id === id)?.name ?? 'A machine';
  const stop = async (targets: StopAt[]) => {
    setStopping(true);
    let count = stopped;
    const failed: Missed[] = [];
    for (const at of targets)
      await source.stopAll(agent.id, at).then(
        (ended) => {
          count += ended;
        },
        (error: unknown) =>
          failed.push({
            at,
            name: nameOf(at.machine),
            why:
              error instanceof EngineError && error.code === 'engine_unreachable'
                ? 'It can’t be reached, so what was started there goes on.'
                : `What was started there goes on. ${error instanceof Error ? error.message : ''}`,
          }),
      );
    setStopped(count);
    setStopping(false);
    if (failed.length) return setMissed(failed);
    close();
    toast(`${countOf(count, 'agent')} stopped.`);
  };
  const where = asked.on > 1 ? ` on ${asked.on} machines` : '';
  return (
    <Ask
      title={missed ? 'Some are still running' : `Stop ${countOf(asked.count, 'agent')}${where}?`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            {missed ? 'Close' : 'Cancel'}
          </Button>
          <Button
            kind="pri"
            disabled={stopping}
            onClick={() => void stop(missed ? missed.map((each) => each.at) : stopsAt(agent, live))}
          >
            {stopping ? 'Stopping…' : missed ? 'Try again' : 'Stop all'}
          </Button>
        </>
      }
    >
      {missed ? (
        <>
          {stopped ? <p className="lede">{`${countOf(stopped, 'agent')} stopped.`}</p> : null}
          <ul className="sb-missed" role="alert">
            {missed.map(({ at, name, why }) => (
              <li key={`${at.machine} ${at.from}`}>
                <b>{name}</b>
                <span>{why}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="lede">Their turns end now, and they are archived with their work kept.</p>
          <p className="lede">{`${agent.name} stays open, but can’t lead others until you turn it on again.`}</p>
        </>
      )}
    </Ask>
  );
}
