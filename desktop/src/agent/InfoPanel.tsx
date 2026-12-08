import { cx, Icon, IconButton, Light, Tool } from '../kit.tsx';
import type { Agent, Conversation, Workspace, WorktreeState } from '../model/types.ts';
import { closeInfo, showTab } from '../model/ui.ts';
import { finishes, landable, methods } from '../model/worktree.ts';
import { useSource, useWorld } from '../world.tsx';
import { SubagentRow, waitingOn } from './Chat.tsx';

const total = (workspace: Workspace, key: 'added' | 'removed') =>
  workspace.changes.reduce((sum, file) => sum + file[key], 0);

/** Info: what this agent is doing, how it is set up and what it holds. It is not one of the tabs: the chat's info
 *  button opens it over the utility island, and closing it gives the tabs back. Each line under "Right now" has a
 *  button that closes Info and goes to where that thing is. */
export function InfoPanel({ agent, workspace, open }: { agent: Agent; workspace: Workspace; open: boolean }) {
  const conversation: Conversation | undefined = useWorld((world) => world.conversations[agent.id]);
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === agent.runtime));
  const close = () => closeInfo(agent.id);
  const waiting = waitingOn(conversation);
  const running = conversation?.subagentsRunning ?? [];
  const server = workspace.terminals.find((terminal) => terminal.port !== null);
  const quiet = !waiting && !workspace.changes.length && !server;

  return (
    <div className="infop" role="region" aria-label={`Info about ${agent.name}`} inert={!open}>
      <header className="ih">
        <Icon name="info" />
        <h2>Info</h2>
        <small className="clip">About {agent.name}</small>
        <span className="grow" />
        <IconButton icon="x" label="Close Info" onClick={close} />
      </header>
      <div className="scroll">
        <h3 className="cap">Right now</h3>
        <ul className="list rows">
          {waiting ? (
            <li>
              <Light tone="you" className="gutter" />
              <span className="grow clip">Waiting for your answer</span>
              <small className="clip w-only">{waiting.kind === 'ask' ? waiting.command : waiting.title}</small>
              <Tool label="Answer" keep onClick={close} />
            </li>
          ) : null}
          {workspace.changes.length ? (
            <li>
              <Icon name="changes" />
              <span className="grow clip">
                {workspace.changes.length} {workspace.changes.length === 1 ? 'file' : 'files'} changed
              </span>
              <b className="add">+{total(workspace, 'added')}</b>
              {total(workspace, 'removed') ? <b className="del">&minus;{total(workspace, 'removed')}</b> : null}
              <Tool label="Review" keep onClick={() => showTab(agent.id, 'changes')} />
            </li>
          ) : null}
          {server ? (
            <li>
              <Icon name="web" />
              <span className="grow clip">Dev server on port {server.port}</span>
              <Tool label="Open" keep onClick={() => showTab(agent.id, 'web')} />
            </li>
          ) : null}
          {quiet ? (
            <li>
              <Light tone="idle" className="gutter" />
              <span className="grow clip">Nothing is waiting on you</span>
            </li>
          ) : null}
        </ul>

        {running.length ? (
          <>
            <h3 className="cap">{`Subagents at work · ${running.length}`}</h3>
            <div className="info-subagents">
              {running.map((each) => (
                <SubagentRow subagent={each} key={each.id} />
              ))}
            </div>
          </>
        ) : null}

        <h3 className="cap">Setup</h3>
        <ul className="list rows">
          <li>
            <Icon name="agents" />
            <span className="k">Runs</span>
            <span className="grow clip">
              {[runtime?.name ?? agent.runtime, agent.model].filter(Boolean).join(', ')}
            </span>
          </li>
          {/* The folder it works in is the one it was started in, for its whole life: a folder elsewhere it reaches as
              its runtime lets it, asking first where its mode says to. */}
          <li>
            <Icon name="folder" />
            <span className="k">Folder</span>
            <span className="grow clip mono">{agent.folder}</span>
            <Tool label="Open" keep onClick={() => showTab(agent.id, 'files')} />
          </li>
          <li>
            <Icon name="branch" />
            <span className="k">Branch</span>
            <span className="grow clip">
              <span className="mono">{agent.branch}</span>
              {!agent.base || agent.branch === agent.base ? null : (
                <>
                  , from <span className="mono">{agent.base}</span>
                </>
              )}
            </span>
          </li>
          {/* Whether it works apart, in a worktree of its own, is chosen when it is started, and stays so. */}
          <li>
            <Icon name="worktree" />
            <span className="k">Worktree</span>
            <span className="grow clip">
              {agent.worktree ? 'Its own, apart from the folder' : 'None: it works in the folder itself'}
            </span>
          </li>
          {workspace.worktree ? <WorktreeRows agent={agent} worktree={workspace.worktree} /> : null}
        </ul>
      </div>
    </div>
  );
}

/** Its own worktree, where a source knows it: how far it and its base are apart, bringing the base in, landing on it,
 *  and what happens when it finishes a turn. */
function WorktreeRows({ agent, worktree }: { agent: Agent; worktree: WorktreeState }) {
  const source = useSource();
  const apart =
    [worktree.ahead ? `${worktree.ahead} ahead` : '', worktree.behind ? `${worktree.behind} behind` : '']
      .filter(Boolean)
      .join(', ') || 'level';
  return (
    <>
      <li>
        <Icon name="branch" />
        <span className="k">Apart</span>
        <span className="grow clip">
          <span className="mono">{worktree.branch}</span> is {apart} with <span className="mono">{worktree.base}</span>
          {worktree.changed ? `, ${worktree.changed} not committed` : ''}
        </span>
        {worktree.behind > 0 ? (
          <Tool label={`Bring ${worktree.base}'s changes in`} keep onClick={() => source.updateWorktree(agent.id)}>
            Update
          </Tool>
        ) : null}
        {landable(worktree) ? (
          <Tool
            label={`Land ${worktree.branch} on ${worktree.base}`}
            keep
            onClick={() => source.landWorktree(agent.id)}
          >
            Land
          </Tool>
        ) : null}
      </li>
      {worktree.conflicts.length ? (
        <li className="warn">
          <Icon name="changes" />
          <span className="k">Conflicts</span>
          <span className="grow clip mono">{worktree.conflicts.join(', ')}</span>
        </li>
      ) : null}
      {
        <>
          <li>
            <Icon name="check" />
            <span className="k">When it finishes</span>
            <div className="seg" role="group" aria-label="When it finishes a turn">
              {finishes.map((each) => (
                <button
                  type="button"
                  className={cx(worktree.finish === each.id && 'on')}
                  aria-pressed={worktree.finish === each.id}
                  key={each.id}
                  onClick={() => source.setWorktreeWay(agent.id, { finish: each.id })}
                >
                  {each.name}
                </button>
              ))}
            </div>
          </li>
          <li>
            <Icon name="merge" />
            <span className="k">How it lands</span>
            <div className="seg" role="group" aria-label="How its work lands">
              {methods.map((method) => (
                <button
                  type="button"
                  className={cx(worktree.method === method.id && 'on')}
                  aria-pressed={worktree.method === method.id}
                  key={method.id}
                  title={method.note}
                  onClick={() => source.setWorktreeWay(agent.id, { method: method.id })}
                >
                  {method.name}
                </button>
              ))}
            </div>
          </li>
        </>
      }
    </>
  );
}
