import { useEffect, useState } from 'react';
import { Switch } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import type { CountedDay, Counts } from '../model/counts.ts';
import { useSource } from '../world.tsx';

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url);
const dated = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const numbers = ({ day, sessions, sandboxed }: CountedDay) =>
  `${dated(day)}: ${sessions} ${sessions === 1 ? 'agent' : 'agents'} worked, ${sandboxed} sandboxed`;

export function DailyCount() {
  const source = useSource().counts;
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => {
    let over = false;
    source.read().then(
      (read) => !over && setCounts(read),
      () => undefined,
    );
    return () => {
      over = true;
    };
  }, [source]);
  if (!counts) return null;
  const turn = (on: boolean) => void source.turn(on).then(setCounts, (error: Error) => toast(error.message));
  const host = hostOf(counts.to);
  const waiting = counts.waiting.map((day) => `${numbers(day)}. Not sent yet.`);
  const sent = counts.sent.map((day) => `${numbers(day)}. Sent.`);
  const waits = counts.since !== null && counts.since > new Date().toISOString().slice(0, 10);
  const nothing = waits ? `Starts on ${dated(counts.since ?? '')}, with the first full day.` : 'Nothing counted yet.';
  return (
    <li>
      <span className="k">Daily count</span>
      <span className="grow said">
        <b>Send {host} a daily count</b>
        <small>
          Once a day it sends the day, how many agents worked on this computer and how many were sandboxed. No names,
          nothing about the work, and {host} doesn’t keep which computer it came from. Except for its own team’s, a
          day’s totals show there only once several computers, from more than one workspace, sent theirs.
        </small>
        {counts.on ? [...waiting.reverse(), ...sent].map((line) => <small key={line}>{line}</small>) : null}
        {counts.on && waiting.length + sent.length === 0 ? <small>{nothing}</small> : null}
      </span>
      <Switch label={`Send ${host} a daily count`} on={counts.on} onChange={turn} />
    </li>
  );
}
