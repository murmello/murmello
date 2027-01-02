import { useEffect, useState, useSyncExternalStore } from 'react';
import { agentPath, call, machinesNow, onMachines } from '../engine/client.ts';
import { type Json, object, string } from '../engine/json.ts';
import { cx, State, type Tone } from '../kit.tsx';
import { Logo } from '../window/Logo.tsx';
import { WatchedChanges } from './WatchedChanges.tsx';
import { WatchedTerminal } from './WatchedTerminal.tsx';

const AGAIN = 4000;
const STATES: Record<string, { tone: Tone; words: string }> = {
  created: { tone: 'idle', words: 'Starting' },
  starting: { tone: 'idle', words: 'Starting' },
  idle: { tone: 'idle', words: 'Idle' },
  failed: { tone: 'idle', words: 'Stopped' },
  running: { tone: 'working', words: 'Working' },
  waiting_user: { tone: 'you', words: 'Waiting for its owner' },
  ended: { tone: 'idle', words: 'Ended' },
};
const TABS = [
  { id: 'terminal', name: 'Terminal' },
  { id: 'changes', name: 'Changes' },
] as const;

const until = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function Watched({ agent, name, over }: { agent: string; name: string; over: boolean }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('terminal');
  return (
    <section className="isle grow shared-body">
      <div className="tabs" role="tablist" aria-label="What to watch">
        {TABS.map((each) => (
          <button
            type="button"
            role="tab"
            className={cx('tab', tab === each.id && 'on')}
            aria-selected={tab === each.id}
            key={each.id}
            onClick={() => setTab(each.id)}
          >
            {each.name}
          </button>
        ))}
      </div>
      <div className="shared-pane" hidden={tab !== 'terminal'}>
        <WatchedTerminal agent={agent} name={name} over={over} />
      </div>
      {tab === 'changes' ? (
        <div className="shared-pane uisle">
          <WatchedChanges agent={agent} />
        </div>
      ) : null}
    </section>
  );
}

export function SharedSession({ machine, agent, expires }: { machine: string; agent: string; expires: number }) {
  const reached = useSyncExternalStore(onMachines, () => machinesNow().find((each) => each.id === machine));
  const online = reached?.state === 'ready';
  const [record, setRecord] = useState<{ name: string; state: string } | null>(null);
  useEffect(() => {
    if (!online) return;
    let over = false;
    const read = () =>
      call('GET', agentPath(agent)).then(
        (said) => {
          const found = object(said as Json, 'agent');
          if (!over && found)
            setRecord({ name: string(found, 'name') ?? 'Shared session', state: string(found, 'state') ?? 'idle' });
        },
        () => undefined,
      );
    void read();
    const timer = window.setInterval(() => void read(), AGAIN);
    return () => {
      over = true;
      window.clearInterval(timer);
    };
  }, [agent, online]);
  const name = record?.name ?? 'Shared session';
  const state = record ? STATES[record.state] : undefined;
  useEffect(() => {
    document.title = `${name} · Murmello`;
  }, [name]);

  return (
    <main className="shared">
      <header className="shared-top">
        <Logo />
        <h1 className="clip">{name}</h1>
        {online && state ? <State tone={state.tone}>{state.words}</State> : null}
        {online ? null : <State tone="off">{reached?.state === 'failed' ? 'Over' : 'Connecting'}</State>}
        <span className="grow" />
        <span className="chip">View only</span>
        {reached?.state === 'failed' ? null : (
          <small className="shared-until">Until {until.format(expires * 1000)}</small>
        )}
      </header>
      {reached?.state === 'failed' ? (
        <p className="shared-over" role="alert">
          {reached.problem ?? 'This link no longer opens the session.'}
        </p>
      ) : null}
      <Watched agent={agent} name={name} over={reached?.state === 'failed'} />
    </main>
  );
}
