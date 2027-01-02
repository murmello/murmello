import { useState } from 'react';
import { AgentMark, Button, Switch, statusWords } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { webPage } from '../lib/web.ts';
import { canLead, countOf, type Leads, startedEnded, startedLive } from '../model/leads.ts';
import type { Agent, Machine } from '../model/types.ts';
import { go } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { Section } from './SandboxSection.tsx';
import { StopAll } from './StopAll.tsx';
import { TurnOnLeading } from './TurnOnLeading.tsx';

const dateWords = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function Elsewhere({ leads, machines }: { leads: Leads; machines: Machine[] }) {
  const names = leads.machines.map((id) => machines.find((each) => each.id === id)?.name);
  const over = leads.expires !== null && leads.expires <= Date.now();
  const away = machines.filter((each) => each.state !== 'ready').map((each) => each.name);
  return (
    <>
      <dl className="kv sb-elsewhere">
        <dt>Also on</dt>
        <dd>{names.every(Boolean) ? names.join(', ') : countOf(names.length, 'other machine')}</dd>
        {leads.expires === null ? null : (
          <>
            <dt>{over ? 'Ended' : 'Until'}</dt>
            <dd>{dateWords(leads.expires)}</dd>
          </>
        )}
      </dl>
      {away.length ? <p>{`${away.join(', ')} can’t be reached, so anything it started there isn’t shown.`}</p> : null}
    </>
  );
}

function Started({ agent }: { agent: Agent }) {
  const world = useWorld((now) => now);
  const [all, setAll] = useState(false);
  const live = startedLive(world, agent);
  const ended = startedEnded(world, agent);
  const shown = [...live, ...(all ? ended : [])];
  const machines = world.machines.map(({ id }) => id).filter((id) => shown.some((each) => each.machine === id));
  const named = machines.length > 1 || machines.some((each) => each !== agent.machine);
  return (
    <div className="sb-started">
      {machines.map((machine) => (
        <section key={machine}>
          {named ? <small>{world.machines.find((each) => each.id === machine)?.name}</small> : null}
          <ul className="sb-rows">
            {shown
              .filter((each) => each.machine === machine)
              .map((each) => (
                <li key={each.id}>
                  <AgentMark {...('status' in each ? { status: each.status, agent: each.id } : { asleep: true })} />
                  <button
                    type="button"
                    className="link clip"
                    data-tip={`Open ${each.name}`}
                    onClick={() => go({ screen: 'agent', agent: each.id })}
                  >
                    {each.name}
                  </button>
                  <span className="grow" />
                  <small>{'status' in each ? statusWords[each.status] : 'Archived'}</small>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {ended.length ? (
        <Button kind="quiet" small onClick={() => setAll(!all)}>
          {all ? 'Hide archived' : `Show ${ended.length} archived`}
        </Button>
      ) : null}
    </div>
  );
}

export function LeadsOthers({ agent }: { agent: Agent }) {
  const source = useSource().leads;
  const machines = useWorld((world) => world.machines);
  const running = useWorld((world) => startedLive(world, agent).length);
  const ended = useWorld((world) => startedEnded(world, agent).length);
  const [asking, setAsking] = useState<'on' | 'stop' | null>(null);
  const [sending, setSending] = useState(false);
  const { leads } = agent;
  const able = canLead(agent);
  const Allowed = webPage()?.LeadsElsewhere;
  const here = machines.find((each) => each.id === agent.machine)?.name ?? 'this machine';
  const turnOff = () => {
    setSending(true);
    source
      .turnOff(agent.id)
      .then(
        () => toast(running ? `Turned off. ${countOf(running, 'agent')} it started go on.` : 'Turned off.'),
        (error: unknown) => toast(error instanceof Error ? error.message : 'It couldn’t be turned off.', 6000),
      )
      .finally(() => setSending(false));
  };
  const about = leads
    ? `It can list, read, start, message and wait for agents on ${here}${leads.machines.length ? ' and where you allowed it below' : ''}, with up to ${leads.most} it started running at once. It can’t answer or approve anything.`
    : able
      ? `Off. Turned on, it can start and message other agents on ${here}. It can never answer or approve anything.`
      : 'Only a program in Murmello’s own sandbox can lead others, and this one isn’t in it. Start a new agent sandboxed, in a terminal, to let it.';
  return (
    <Section
      title="Leads other agents"
      about={about}
      aside={
        <Switch
          label="Lead other agents"
          on={!!leads}
          disabled={sending || (!leads && !able)}
          onChange={(on) => (on ? setAsking('on') : turnOff())}
        />
      }
    >
      {leads?.restart ? (
        <div className="banner" role="status">
          <div className="grow">
            <span>It may have to be started again first.</span>
            <small>
              A program that ran before this was turned on gets it only then. Archive it, then choose Start again.
            </small>
          </div>
        </div>
      ) : null}
      {Allowed ? (
        <Allowed agent={agent} key={agent.id} />
      ) : leads?.machines.length ? (
        <Elsewhere leads={leads} machines={machines} />
      ) : null}
      {running || ended ? (
        <>
          <h6 className="sb-started-head">
            <span className="grow">
              {running ? `${countOf(running, 'agent')} it started` : 'None it started run now'}
            </span>
            {running ? (
              <Button kind="sec" small onClick={() => setAsking('stop')}>
                Stop all…
              </Button>
            ) : null}
          </h6>
          <Started agent={agent} />
        </>
      ) : null}
      {asking === 'on' ? <TurnOnLeading agent={agent} here={here} close={() => setAsking(null)} /> : null}
      {asking === 'stop' ? <StopAll agent={agent} close={() => setAsking(null)} /> : null}
    </Section>
  );
}
