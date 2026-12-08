import { useCallback, useEffect, useRef, useState } from 'react';
import { Chat } from '../agent/Chat.tsx';
import { Composer } from '../agent/Composer.tsx';
import { ReplyOver } from '../agent/ReplyOver.tsx';
import { Empty } from '../kit.tsx';
import type { Conversation } from '../model/types.ts';
import { useSource, useWorld } from '../world.tsx';

const empty: Conversation = { entries: [], working: null };

/**
 * The Workspace agent's chat, as a tab: the one agent that sees and directs the others on this machine, the same chat
 * whichever agent's island shows it. It is asked of the engine the first time the tab shows, when there is none yet,
 * and its conversation is kept open while the tab shows.
 */
export function WorkspacePane({ showing }: { showing: boolean }) {
  const source = useSource();
  const agent = useWorld((world) => world.workspaceAgent);
  const conversation =
    useWorld((world) => (world.workspaceAgent ? world.conversations[world.workspaceAgent.id] : undefined)) ?? empty;
  const reached = useWorld((world) => world.engine.reached);
  const [problem, setProblem] = useState<string | null>(null);

  const open = useCallback(() => {
    setProblem(null);
    source
      .openWorkspaceAgent()
      .catch((failed: unknown) => setProblem(failed instanceof Error ? failed.message : 'Try again in a moment.'));
  }, [source]);

  useEffect(() => {
    if (!showing) return;
    source.showWorkspaceAgent(true);
    return () => source.showWorkspaceAgent(false);
  }, [source, showing]);

  // Asked once by itself; after a failure, only when the person asks again.
  const asked = useRef(false);
  useEffect(() => {
    if (!showing || agent || asked.current || !reached) return;
    asked.current = true;
    open();
  }, [showing, agent, reached, open]);

  return (
    <div className="pane p-workspace talk" role="tabpanel" aria-label="Workspace agent">
      {agent ? (
        <ReplyOver>
          <Chat agent={agent.id} conversation={conversation} key={agent.id} />
          <Composer
            agent={agent}
            working={agent.status === 'working'}
            placeholder="Ask about your agents, or say what to have them do"
          />
        </ReplyOver>
      ) : problem ? (
        <Empty
          icon="chat"
          title="The Workspace agent couldn’t be opened"
          actions={[{ words: 'Try again', icon: 'reload', run: open }]}
        >
          {problem}
        </Empty>
      ) : (
        <Empty icon="chat" title="Workspace agent">
          One chat for all your agents: ask what they are doing, or say what to have them do.
        </Empty>
      )}
    </div>
  );
}
