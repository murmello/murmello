import { homeMachine } from '../engine/client.ts';
import { useStore } from '../model/store.ts';
import { startMenu } from '../model/ui.ts';
import { useWorld } from '../world.tsx';
import { AgentStarter } from './AgentStarter.tsx';
import { AgentTable, MachineTiles } from './Fleet.tsx';
import { Starter } from './Starter.tsx';

function EngineProblem() {
  const problem = useWorld((world) => {
    const home = world.machines.find((machine) => machine.id === homeMachine());
    return home?.state === 'failed' ? (home.problem ?? 'Its engine isn’t running.') : null;
  });
  if (!problem) return null;
  return (
    <div className="banner warn" role="status">
      <div className="grow">
        <span>Agents can’t start on this computer right now.</span>
        <small>{problem}</small>
      </div>
    </div>
  );
}

export function Home() {
  const menu = useStore(startMenu, (state) => state);
  const running = useWorld((world) => world.agents.length > 0);
  const reachable = useWorld((world) => world.machines.some((machine) => !machine.guest));
  const starter = (
    <div className="menu starter-card">{menu ? <AgentStarter id="start-home" /> : <Starter id="start-home" />}</div>
  );
  if (!running && !reachable) {
    return (
      <div className="isles">
        <section className="isle grow" aria-label="Add your first machine">
          <div className="first">
            <header>
              <h1>Add your first machine</h1>
              <p>
                Agents run on computers of yours: this one, a server or a VM. Add one, and you can start agents on it
                and steer them from here.
              </p>
            </header>
            <MachineTiles />
          </div>
        </section>
      </div>
    );
  }
  if (!running) {
    return (
      <div className="isles">
        <section className="isle grow" aria-label="Start your first agent">
          <div className="first">
            <header>
              <h1>Run your first agent</h1>
              <p>
                Pick a folder and what to run in it. It keeps working when you close this window, and you can steer it
                from any of your computers.
              </p>
            </header>
            <EngineProblem />
            {starter}
            <h6>Where agents can run</h6>
            <MachineTiles />
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="isles fleet">
      <section className="isle grow" aria-label="Overview">
        <header className="ih under-corner">
          <h2>Overview</h2>
        </header>
        <div className="fleet-body">
          <EngineProblem />
          <MachineTiles />
          <AgentTable />
        </div>
      </section>
      <section className="isle fleet-new" aria-label="Start a new agent">
        <header className="ih">
          <h2>New agent</h2>
        </header>
        {starter}
      </section>
    </div>
  );
}
