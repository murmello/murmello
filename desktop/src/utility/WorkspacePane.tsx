import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentTerminal } from '../agent/AgentTerminal.tsx';
import { Empty } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { useStore } from '../model/store.ts';
import { workspaceCommand } from '../model/workspace-command.ts';
import { useSource, useWorld } from '../world.tsx';

const same = (one: readonly string[] | undefined, other: readonly string[]) =>
  one !== undefined && one.length === other.length && one.every((word, at) => word === other[at]);

export function WorkspacePane({ showing }: { showing: boolean }) {
  const source = useSource();
  const agent = useWorld((world) => world.workspaceAgent);
  const reached = useWorld((world) => world.engine.reached);
  const line = useStore(workspaceCommand, (state) => state);
  const [problem, setProblem] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const asked = useRef<string | null>(null);

  const open = useCallback(() => {
    setProblem(null);
    setOpening(true);
    source
      .openWorkspaceAgent(commandFor(line))
      .catch((failed: unknown) => setProblem(failed instanceof Error ? failed.message : 'Try again in a moment.'))
      .finally(() => setOpening(false));
  }, [source, line]);

  const running = agent !== null && same(agent.command, commandFor(line));
  useEffect(() => {
    if (!showing || !reached || running || asked.current === line) return;
    asked.current = line;
    open();
  }, [showing, reached, running, line, open]);

  return (
    <div className="pane p-workspace" role="tabpanel" aria-label="Workspace agent">
      {agent && running ? (
        showing ? (
          <AgentTerminal agent={agent} beside key={agent.id} />
        ) : null
      ) : problem ? (
        <Empty
          icon="chat"
          title="The Workspace agent couldn’t be started"
          actions={[{ words: 'Try again', icon: 'reload', run: open }]}
        >
          {problem}
        </Empty>
      ) : (
        <Empty
          icon="chat"
          title="Workspace agent"
          actions={reached && !opening ? [{ words: 'Start', icon: 'play', run: open }] : []}
        />
      )}
    </div>
  );
}
