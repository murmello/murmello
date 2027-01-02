import { useState } from 'react';
import { AgentMark, Button, IconButton, Switch } from '../kit.tsx';
import { timeOfDay } from '../lib/time.ts';
import type { ComputerAccess } from '../model/computer.ts';
import { complain, useComputerAccess } from '../model/computer-access.ts';
import type { Agent } from '../model/types.ts';
import { ComputerPermissions } from '../utility/ComputerPermissions.tsx';
import { useSource, useWorld } from '../world.tsx';

const MACHINE = 'this';

export function ComputerSettings() {
  const source = useSource().computer;
  const { value: access, problem, change, again } = useComputerAccess(MACHINE, true);
  const all = useWorld((world) => world.agents);
  const [asking, setAsking] = useState(false);

  if (!access) return <p className="lede">{problem ?? 'Reading…'}</p>;
  if (!access.available)
    return (
      <p className="lede">
        Computer use lets agents work in this computer’s apps, in the background. It takes a Mac, with a Murmello that
        has it, and this one doesn’t.
      </p>
    );

  const turn = (on: boolean) => {
    change((now) => ({ ...now, on }));
    void source
      .allow(MACHINE, on)
      .then(change)
      .catch((error: unknown) => {
        complain(error);
        void again();
      });
  };
  const forget = (app: string) => {
    change((now) => ({ ...now, apps: now.apps.filter((each) => each.id !== app) }));
    void source
      .forget(MACHINE, app)
      .catch(complain)
      .then(() => again());
  };
  const agents = all.filter((agent) => agent.machine === MACHINE);
  const using = agents.filter((agent) => agent.computer && agent.computer.state !== 'resting');
  const flip = (on: boolean) => (!on && using.length ? setAsking(true) : turn(on));

  return (
    <>
      <p className="lede">Still being worked on, and off until you turn it on.</p>
      <ul className="cu-permits">
        <li>
          <span className="grow">
            <b>Computer use</b>
            <small>
              Agents work in this Mac’s apps the way you would, in the background: your pointer, your keyboard and the
              window in front stay yours. An agent gets this when it starts.
            </small>
          </span>
          <Switch label="Computer use" on={access.on} onChange={flip} />
        </li>
      </ul>
      {asking && access.on && using.length ? (
        <div className="banner warn cu-turn-off" role="alertdialog" aria-label="Turn computer use off?">
          <div className="grow">
            <span>
              {using.length === 1
                ? `${using[0]?.name} is using ${using[0]?.computer?.app}.`
                : `${using.length} agents are using this Mac’s apps.`}
            </span>
            <small>Turning computer use off stops that at once.</small>
          </div>
          <Button kind="quiet" small onClick={() => setAsking(false)}>
            Keep it on
          </Button>
          <Button
            kind="sec"
            small
            onClick={() => {
              setAsking(false);
              turn(false);
            }}
          >
            Turn it off
          </Button>
        </div>
      ) : null}
      {access.on ? (
        <>
          <h6>What macOS has to allow</h6>
          <ComputerPermissions access={access} machine={MACHINE} changed={change} />
          <h6>Agents</h6>
          <ul className="list rows form cu-agents">
            {agents.length ? null : <li className="quiet">No agents on this Mac yet.</li>}
            {agents.map((agent) => (
              <AgentRow key={agent.id} agent={agent} access={access} change={change} again={again} />
            ))}
          </ul>
          <h6>Apps</h6>
          <ul className="list rows form">
            {access.apps.length ? null : (
              <li className="quiet">None yet. An agent asks you the first time it wants to use one.</li>
            )}
            {access.apps.map((app) => (
              <li key={app.id}>
                <span className="grow said">
                  <b>{app.name}</b>
                  <small>{app.until ? `Allowed until ${timeOfDay(app.until)}` : 'Always allowed'}</small>
                </span>
                <IconButton icon="x" label={`Ask again about ${app.name}`} onClick={() => forget(app.id)} />
              </li>
            ))}
          </ul>
          <p className="ia-about cu-never">
            Password managers, terminals and Murmello itself are never open to agents, and passwords are yours to type.
          </p>
        </>
      ) : null}
    </>
  );
}

function AgentRow({
  agent,
  access,
  change,
  again,
}: {
  agent: Agent;
  access: ComputerAccess;
  change: (next: (now: ComputerAccess) => ComputerAccess) => void;
  again: () => Promise<void>;
}) {
  const source = useSource().computer;
  const known = access.agents.find((each) => each.id === agent.id);
  const able = known?.able !== false;
  const on = able && known?.on !== false;
  const turn = (next: boolean) => {
    change((now) => ({
      ...now,
      agents: now.agents.map((each) => (each.id === agent.id ? { ...each, on: next } : each)),
    }));
    void source
      .allowAgent(agent.id, next)
      .catch(complain)
      .then(() => again());
  };
  const says = !able
    ? 'Its program can’t take this yet'
    : !on
      ? 'Kept out of your apps'
      : agent.computer?.state === 'working'
        ? `Working in ${agent.computer.app}`
        : known?.linked
          ? 'Ready'
          : 'Has it once it is started again';
  return (
    <li>
      <AgentMark status={agent.status} agent={agent.id} />
      <span className="grow said">
        <b>{agent.name}</b>
        <small>{says}</small>
      </span>
      <Switch label={`Let ${agent.name} use apps`} on={on} disabled={!able} onChange={turn} />
    </li>
  );
}
