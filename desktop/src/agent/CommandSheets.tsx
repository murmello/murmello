import { type ReactNode, useEffect, useState } from 'react';
import { Button, cx, Icon, IconButton, WorkingMark } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { agoWords, turnClock, useNow } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { panelTitles } from '../model/commands.ts';
import { useStore } from '../model/store.ts';
import type { Agent, BackgroundTaskView, McpServerView, Panel, PanelName } from '../model/types.ts';
import { type CommandView, closeSheet, ui } from '../model/ui.ts';
import { Sheet } from '../screens/Sheet.tsx';
import { agentIn, useSource, useWorld } from '../world.tsx';
import { Breakdown, usedWords } from './ContextMeter.tsx';
import { useCommands } from './useCommands.ts';

/** What Murmello draws for an agent's own `/` commands, in the window's sheet: its context, its MCP servers, what it
 *  runs in the background, every command, or one of the panels its coding agent says. */

const CANT = 'This agent can’t say that yet.';

const titles: Record<CommandView, string> = {
  ...panelTitles,
  context: 'Context window',
  mcp: 'MCP servers',
  tasks: 'Background tasks',
  help: 'Commands',
};

export function CommandSheets() {
  const sheet = useStore(ui, (state) => (state.sheet?.kind === 'command' ? state.sheet : null));
  const agent = useWorld((world) => agentIn(world, sheet?.agent));
  const open = !!sheet && !!agent;
  return (
    <Sheet open={open} label={sheet ? titles[sheet.view] : 'Command'} className="cmd-sheet">
      {sheet && agent ? <View key={`${sheet.agent}:${sheet.view}`} agent={agent} view={sheet.view} /> : null}
    </Sheet>
  );
}

function View({ agent, view }: { agent: Agent; view: CommandView }) {
  if (view === 'context') return <ContextView agent={agent.id} />;
  if (view === 'mcp') return <McpView agent={agent.id} />;
  if (view === 'tasks') return <TasksView agent={agent.id} />;
  if (view === 'help') return <HelpView agent={agent} />;
  return <PanelView agent={agent} name={view} />;
}

/** A sheet's head: its title, a line under it, what else stands there, and Close. */
function Head({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ch cmd-head">
      <div className="grow">
        <h1>{title}</h1>
        {detail ? <small>{detail}</small> : null}
      </div>
      {children}
      <IconButton icon="x" label="Close" onClick={closeSheet} />
    </header>
  );
}

/** A quiet line where there is nothing to list, or nothing yet. */
const Quiet = ({ children, reading }: { children: ReactNode; reading?: boolean }) => (
  <p className="cmd-quiet" {...(reading ? { 'aria-busy': true } : {})}>
    {reading ? <WorkingMark size={14} /> : null}
    <span>{children}</span>
  </p>
);

function ContextView({ agent }: { agent: string }) {
  const source = useSource();
  const context = useWorld((world) => world.conversations[agent]?.context);
  const tells = useWorld((world) => world.conversations[agent]?.tellsContext ?? false);
  useEffect(() => {
    if (tells) source.askContext?.(agent);
  }, [tells, agent, source]);
  return (
    <div className="sheet-in">
      <Head title="Context window" detail={context ? usedWords(context) : undefined} />
      {context ? (
        <div className="ctx-sheet">
          <Breakdown context={context} tells={tells} />
        </div>
      ) : (
        <Quiet reading={tells}>{tells ? 'Reading what fills it…' : CANT}</Quiet>
      )}
    </div>
  );
}

/** How long the servers asked for are waited for before the sheet says they can't be said. */
const MCP_WAIT = 5000;

/** How a server is reached, and where it was set up, in plain words. */
const typeWords: Record<string, string> = { stdio: 'Local program', http: 'Web', sse: 'Web', sdk: 'Built in' };
const typeIcons: Record<string, string> = { stdio: 'terminal', http: 'web', sse: 'web', sdk: 'code' };
const scopeWords: Record<string, string> = {
  user: 'All your projects',
  project: 'This project',
  local: 'Just you, here',
  plugin: 'Plugin',
  managed: 'Managed',
  enterprise: 'Managed',
  claudeai: 'Connector',
  dynamic: 'Added for this agent',
};
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function McpView({ agent }: { agent: string }) {
  const source = useSource();
  const servers = useWorld((world) => world.conversations[agent]?.mcp);
  const lists = useWorld((world) => world.conversations[agent]?.listsMcp ?? false);
  const acts = useWorld((world) => world.conversations[agent]?.actsOnMcp ?? false);
  /** The servers asked for and not heard yet; `late` once the wait for them is over. */
  const [asking, setAsking] = useState<'waiting' | 'late' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const ask = () => {
    if (!lists || !source.askMcp) return;
    source.askMcp(agent);
    setAsking('waiting');
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: heard again each time the servers come
  useEffect(() => setAsking(null), [servers]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once as the sheet opens, and again once it can be
  useEffect(ask, [lists]);
  useEffect(() => {
    if (asking !== 'waiting') return;
    const wait = window.setTimeout(() => setAsking('late'), MCP_WAIT);
    return () => window.clearTimeout(wait);
  }, [asking]);
  const act = (server: string, what: 'reconnect' | 'enable' | 'disable') => {
    if (!source.mcpAct) return;
    setBusy(server);
    source
      .mcpAct(agent, server, what)
      .catch(() => false)
      .then((done) => done || toast(`${server} couldn’t be ${what === 'reconnect' ? 'reconnected' : 'changed'}.`))
      .finally(() => setBusy(null));
  };
  const body =
    !lists || (!servers && asking !== 'waiting') ? (
      <Quiet>{CANT}</Quiet>
    ) : !servers ? (
      <Quiet reading>Reading its servers…</Quiet>
    ) : !servers.length ? (
      <Quiet>This agent has no MCP servers.</Quiet>
    ) : (
      <table className="cmd-table mcp-table">
        <thead>
          <tr>
            <th scope="col">Server</th>
            <th scope="col">Type</th>
            <th scope="col">Status</th>
            {acts ? (
              <th scope="col">
                <span className="vh">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {servers.map((server) => (
            <McpRow
              key={server.name}
              server={server}
              acts={acts && !!source.mcpAct}
              busy={busy === server.name}
              act={(what) => act(server.name, what)}
            />
          ))}
        </tbody>
      </table>
    );
  return (
    <div className="sheet-in">
      <Head title="MCP servers" detail="The tools this agent reaches through MCP" />
      {body}
      <div className="foot">
        <span className="grow" />
        <Button kind="sec" small icon="reload" disabled={!lists || asking === 'waiting'} onClick={ask}>
          {asking === 'waiting' ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>
    </div>
  );
}

function McpRow({
  server,
  acts,
  busy,
  act,
}: {
  server: McpServerView;
  acts: boolean;
  busy: boolean;
  act: (what: 'reconnect' | 'enable' | 'disable') => void;
}) {
  const type = server.type?.toLowerCase();
  const scope = server.scope?.toLowerCase();
  return (
    <tr>
      <td>
        <span className="mcp-name">
          <span className="tile sm">
            <Icon name={(type && typeIcons[type]) ?? 'code'} size="sm" />
          </span>
          <span className="said">
            <b className="clip">{server.name}</b>
            {server.version ? <small>{`Version ${server.version}`}</small> : null}
          </span>
        </span>
      </td>
      <td>
        <span className="mcp-chips">
          {type ? <span className="chip">{typeWords[type] ?? capital(type)}</span> : null}
          {scope ? <span className="chip">{scopeWords[scope] ?? capital(scope)}</span> : null}
        </span>
      </td>
      <td>
        <McpStatus server={server} />
      </td>
      {acts ? (
        <td className="cmd-acts">
          {server.status === 'failed' || server.status === 'connected' ? (
            <Button kind="quiet" small disabled={busy} onClick={() => act('reconnect')}>
              Reconnect
            </Button>
          ) : null}
          {server.status === 'disabled' ? (
            <Button kind="quiet" small disabled={busy} onClick={() => act('enable')}>
              Turn on
            </Button>
          ) : (
            <Button kind="quiet" small disabled={busy} onClick={() => act('disable')}>
              Turn off
            </Button>
          )}
        </td>
      ) : null}
    </tr>
  );
}

function McpStatus({ server }: { server: McpServerView }) {
  switch (server.status) {
    case 'connected':
      return (
        <span className="mcp-status good">
          <Icon name="check" size="sm" />
          {server.tools !== undefined ? `${server.tools} tool${server.tools === 1 ? '' : 's'}` : 'Connected'}
        </span>
      );
    case 'pending':
      return <span className="mcp-status">Connecting…</span>;
    case 'needs-auth':
      return (
        <span className="mcp-status warn said">
          <b>Needs sign-in</b>
          <small>
            Sign in with <code>claude mcp</code> in a terminal
          </small>
        </span>
      );
    case 'failed':
      return <span className="mcp-status bad">{server.error || 'Couldn’t connect'}</span>;
    case 'disabled':
      return <span className="mcp-status">Off</span>;
    default:
      return <span className="mcp-status">{capital(server.status)}</span>;
  }
}

/** A background task's kind in plain words. */
const kindWords: Record<string, string> = { shell: 'Shell command', agent: 'Subagent', bash: 'Shell command' };
const statusWords: Record<BackgroundTaskView['status'], string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};
const when = (iso: string | undefined) => (iso ? Date.parse(iso) || 0 : 0);

function TasksView({ agent }: { agent: string }) {
  const source = useSource();
  const tasks = useWorld((world) => world.conversations[agent]?.tasks);
  const lists = useWorld((world) => world.conversations[agent]?.listsTasks ?? false);
  useEffect(() => {
    if (lists) source.askTasks?.(agent);
  }, [lists, agent, source]);
  const sorted = [...(tasks ?? [])].sort(
    (a, b) => Number(b.status === 'running') - Number(a.status === 'running') || when(b.startedAt) - when(a.startedAt),
  );
  return (
    <div className="sheet-in">
      <Head title="Background tasks" detail="What this agent runs while it goes on with the conversation" />
      {!lists ? (
        <Quiet>{CANT}</Quiet>
      ) : !tasks ? (
        <Quiet reading>Reading its tasks…</Quiet>
      ) : !sorted.length ? (
        <Quiet>Nothing is running in the background.</Quiet>
      ) : (
        <ul className="list rows cmd-rows">
          {sorted.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              stop={source.stopTask ? () => source.stopTask?.(agent, task.id) : null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function TaskRow({ task, stop }: { task: BackgroundTaskView; stop: (() => void) | null }) {
  const [open, setOpen] = useState(false);
  const running = task.status === 'running';
  const now = useClock(running);
  const started = when(task.startedAt);
  const ended = when(task.endedAt);
  const shell = task.kind === 'shell' || task.kind === 'bash';
  return (
    <li className="task-row">
      <div className="task-line">
        {task.output ? (
          <IconButton
            icon={open ? 'down' : 'right'}
            small
            label={open ? 'Hide its output' : 'Show its output'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          />
        ) : (
          <span className="task-gap" />
        )}
        <span className={cx('grow clip', shell && 'mono')} data-tip={task.title}>
          {task.title}
        </span>
        <span className="chip">{kindWords[task.kind] ?? capital(task.kind)}</span>
        <span className={cx('task-status', task.status)}>
          {running ? <WorkingMark size={14} /> : null}
          {running
            ? started
              ? turnClock(now - started)
              : statusWords.running
            : `${statusWords[task.status]}${ended ? ` · ${agoWords(ended, now).toLowerCase()}` : ''}`}
        </span>
        {running && stop ? (
          <Button kind="quiet" small icon="stop" onClick={stop}>
            Stop
          </Button>
        ) : null}
      </div>
      {open && task.output ? <pre className="task-out">{task.output}</pre> : null}
    </li>
  );
}

/** The time now: told each second while `ticking` (a running task's clock), else each minute. */
function useClock(ticking: boolean): number {
  const minute = useNow();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [ticking]);
  return Math.max(minute, now);
}

/** Every command the reply box offers, grouped as its menu groups them. */
function HelpView({ agent }: { agent: Agent }) {
  const { groups } = useCommands(agent);
  return (
    <div className="sheet-in">
      <Head title="Commands" detail="Type / in the reply box to use one" />
      {groups.map((group) => (
        <section className="group tight" key={group.id}>
          <h6>{group.title}</h6>
          <ul className="list rows cmd-rows">
            {group.commands.map((command) => (
              <li key={command.name}>
                <span className="grow said">
                  <b>
                    <code>{`/${command.name}`}</code>
                    {command.hint ? <span className="cmd-hint">{command.hint}</span> : null}
                  </b>
                  <small>
                    {command.description}
                    {command.aliases?.length ? ` · Also ${command.aliases.map((each) => `/${each}`).join(', ')}` : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Whether a row of the output-style panel is the style in use: the coding agent marks it good, or says so. */
const inUse = (row: Panel['sections'][number]['rows'][number]) =>
  row.tone === 'good' || /\b(in use|current)\b/i.test(row.value ?? '');

/** One of the panels the coding agent says: its sections, each row a label with its value and a note, and a thin bar
 *  in its tone for a row that says how full something is. In Output style a row not in use is pressed to use it. In
 *  Permissions the head holds what it may do without asking. */
function PanelView({ agent, name }: { agent: Agent; name: PanelName }) {
  const source = useSource();
  const can = useWorld((world) => world.conversations[agent.id]?.panels ?? false) && !!source.askPanel;
  const [panel, setPanel] = useState<Panel | null | 'reading'>(can ? 'reading' : null);
  useEffect(() => {
    if (!can) {
      setPanel(null);
      return;
    }
    let alive = true;
    setPanel('reading');
    source.askPanel?.(agent.id, name).then(
      (said) => alive && setPanel(said),
      () => alive && setPanel(null),
    );
    return () => {
      alive = false;
    };
  }, [can, source, agent.id, name]);
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === agent.runtime));
  const styles = name === 'output-styles';
  const choose = (label: string) => {
    source.send(agent.id, `/output-style ${label}`);
    closeSheet();
  };
  return (
    <div className="sheet-in">
      <Head title={panelTitles[name]}>
        {name === 'permissions' && runtime?.modes.length ? (
          <Picker
            label="What it may do without asking"
            value={agent.mode}
            options={runtime.modes.map((mode) => ({
              id: mode.id,
              name: mode.name,
              note: mode.means,
              danger: mode.id === 'bypass',
            }))}
            onPick={(mode) => source.setAgent(agent.id, { mode })}
          />
        ) : null}
      </Head>
      {panel === 'reading' ? (
        <Quiet reading>Reading…</Quiet>
      ) : !panel ? (
        <Quiet>{CANT}</Quiet>
      ) : !panel.sections.some((section) => section.rows.length) ? (
        <Quiet>Nothing to show.</Quiet>
      ) : (
        panel.sections.map((section, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a panel's sections are drawn in the order it says them
          <section className="group tight" key={at}>
            {section.title ? <h6>{section.title}</h6> : null}
            {section.rows.length ? (
              <ul className="list rows cmd-rows">
                {section.rows.map((row, index) => {
                  const words = (
                    <>
                      <span className="grow said">
                        <b>{row.label}</b>
                        {row.note ? <small>{row.note}</small> : null}
                      </span>
                      {row.value ? <span className={cx('cmd-value', row.tone)}>{row.value}</span> : null}
                    </>
                  );
                  const meter =
                    row.meter !== undefined ? (
                      <span
                        className={cx('cmd-meter', row.tone)}
                        role="meter"
                        aria-label={row.label}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(row.meter * 100)}
                      >
                        <i style={{ width: `${Math.min(1, Math.max(0, row.meter)) * 100}%` }} />
                      </span>
                    ) : null;
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a section's rows are drawn in the order it says them
                    <li key={index} className={cx(meter && 'metered')}>
                      {styles && !inUse(row) ? (
                        <button
                          type="button"
                          className="cmd-pick"
                          data-tip="Use this style"
                          onClick={() => choose(row.label)}
                        >
                          {words}
                        </button>
                      ) : (
                        <span className="cmd-line">
                          {words}
                          {styles ? <Icon name="check" size="sm" /> : null}
                        </span>
                      )}
                      {meter}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="cmd-quiet">Nothing here.</p>
            )}
          </section>
        ))
      )}
    </div>
  );
}
