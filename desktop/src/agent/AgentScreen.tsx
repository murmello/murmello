import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Button, cx, Empty, IconButton } from '../kit.tsx';
import { commandShown } from '../lib/command.ts';
import { SideResizer, useSideColumn, widestSide } from '../lib/side-column.tsx';
import { useNow } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { removalWords } from '../model/archived.ts';
import { useStore } from '../model/store.ts';
import type { Conversation } from '../model/types.ts';
import {
  AGENT_DRAG,
  closePane,
  type Edge,
  go,
  openAt,
  type Panes,
  panelShown,
  panesOf,
  setUtilityWidth,
  UTILITY,
  ui,
} from '../model/ui.ts';
import { AsleepBanner, Away, useAway } from '../screens/Asleep.tsx';
import { askToDeleteEnded, startAgain } from '../screens/Ending.tsx';
import { UtilityIsland } from '../utility/UtilityIsland.tsx';
import { PaneAgent, PanelPin, PanelRoom } from '../window/PanelButton.tsx';
import { useSource, useWorld } from '../world.tsx';
import { AgentMenu } from './AgentMenu.tsx';
import { AgentName } from './AgentName.tsx';
import { AgentTerminal } from './AgentTerminal.tsx';
import { Chat } from './Chat.tsx';
import { FolderNoticeBanner } from './FolderNotice.tsx';
import { HeldTaskBanner, SessionRequests } from './Requests.tsx';
import { SessionFacts } from './SessionFacts.tsx';

const empty: Conversation = { entries: [], working: null };

export const widest = (stage: number, gap: number): number => widestSide(stage, gap, UTILITY);

function EndedScreen({ id }: { id: string }) {
  const source = useSource();
  const ended = useWorld((world) => world.ended.find((each) => each.id === id));
  const conversation = useWorld((world) => world.conversations[id]);
  const [starting, setStarting] = useState(false);
  const now = useNow();
  const program = ended?.command;
  const known = Boolean(ended);
  const inTerminal = Boolean(program);
  useEffect(() => {
    if (known && !inTerminal) source.readLog(id).catch(() => toast('Its conversation couldn’t be read.'));
  }, [source, id, known, inTerminal]);
  const away = useAway(id);
  if (!ended && away.length)
    return (
      <div className="isles">
        <Away machines={away} />
      </div>
    );
  if (!ended) {
    return (
      <div className="isles">
        <section className="isle grow">
          <Empty icon="agents" title="This agent is gone">
            It was deleted, or it was archived long enough to be removed.
          </Empty>
        </section>
      </div>
    );
  }
  const start = () => {
    setStarting(true);
    void startAgain(source, ended).then(() => setStarting(false));
  };
  const removal = removalWords(ended, now);
  return (
    <div className="isles">
      <section
        className="isle grow talk"
        aria-label={program ? `${ended.name}, archived` : `Conversation with ${ended.name}, archived`}
      >
        <header className="ih under-corner">
          <h2 className="clip">{ended.name}</h2>
          <span className="chip">Archived</span>
          {removal ? <small className={cx('archived-when clip', ended.holds && 'held')}>{removal.whole}</small> : null}
          <span className="grow" />
          <Button kind="quiet" small onClick={() => askToDeleteEnded([id])}>
            Delete…
          </Button>
          <Button kind="sec" small disabled={starting} onClick={start}>
            {starting ? 'Starting' : 'Start again'}
          </Button>
        </header>
        {ended.heldTask ? (
          <div className="session-asks">
            <HeldTaskBanner task={ended.heldTask} />
          </div>
        ) : null}
        {program ? (
          <Empty icon="terminal" title="Its program ended">
            Start it again to run <span className="mono">{commandShown(program)}</span> in its folder.
          </Empty>
        ) : (
          <Chat agent={id} conversation={conversation ?? empty} key={id} />
        )}
      </section>
    </div>
  );
}

const SHARED = { ...UTILITY, min: 240 } as const;

function edgeAt(x: number, y: number): Edge {
  const across = Math.min(x, 1 - x);
  const down = Math.min(y, 1 - y);
  if (across < down) return x < 0.5 ? 'left' : 'right';
  return y < 0.5 ? 'top' : 'bottom';
}

function AgentPane({
  id,
  corner,
  together,
  place,
}: {
  id: string;
  corner: boolean;
  together: boolean;
  place?: CSSProperties;
}) {
  const agent = useWorld((world) => world.agents.find((each) => each.id === id));
  const utility = useStore(ui, (state) => panelShown(state, id));
  const full = useStore(ui, (state) => state.utilityFull && state.route.screen === 'agent' && state.route.agent === id);
  const width = useStore(ui, (state) => state.utilityWidth);
  const limits = together ? SHARED : UTILITY;
  const column = useSideColumn(width, limits, setUtilityWidth);
  const wash = useRef<HTMLDivElement>(null);
  const aim = (at: Edge | null) => {
    const node = wash.current;
    if (!node || node.dataset.edge === (at ?? '')) return;
    if (at && !node.dataset.edge) {
      node.classList.add('still');
      node.dataset.edge = at;
      void node.offsetWidth;
      node.classList.remove('still');
    } else node.dataset.edge = at ?? '';
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: aim reads the wash through its ref
  useEffect(() => {
    const ended = () => aim(null);
    window.addEventListener('dragend', ended);
    window.addEventListener('drop', ended);
    return () => {
      window.removeEventListener('dragend', ended);
      window.removeEventListener('drop', ended);
    };
  }, []);
  useEffect(() => {
    if (!agent && together) closePane(id);
  }, [agent, together, id]);

  if (!agent) return together ? null : <EndedScreen id={id} />;

  const focus = () => {
    const route = ui.get().route;
    if (route.screen !== 'agent' || route.agent !== id) go({ screen: 'agent', agent: id });
  };
  return (
    <PaneAgent.Provider value={id}>
      <div
        role="group"
        aria-label={agent.name}
        data-agent={id}
        className={cx('isles agent-pane', !utility && 'util-closed', full && 'util-full')}
        ref={column.stage}
        style={
          {
            ...place,
            '--util-w': `${width}px`,
            viewTransitionName: `pane-${id}`,
            viewTransitionClass: 'pane',
          } as CSSProperties
        }
        onPointerDownCapture={together ? focus : undefined}
        onFocusCapture={together ? focus : undefined}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(AGENT_DRAG)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          const box = event.currentTarget.getBoundingClientRect();
          const at = edgeAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
          aim(at);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) aim(null);
        }}
        onDrop={(event) => {
          const dropped = event.dataTransfer.getData(AGENT_DRAG);
          const at = (wash.current?.dataset.edge || null) as Edge | null;
          aim(null);
          if (!dropped || !at) return;
          event.preventDefault();
          openAt(dropped, id, at);
        }}
      >
        <section
          className="isle grow talk"
          aria-label={agent.command ? `${agent.name}’s terminal` : `Conversation with ${agent.name}`}
        >
          <header className={cx('ih', corner && !full && 'under-corner')}>
            <AgentName agent={agent} />
            <SessionFacts agent={agent} />
            <AgentMenu agent={agent} alone />
            {together ? <IconButton icon="x" label="Close this pane" onClick={() => closePane(id)} /> : null}
            <PanelRoom />
          </header>
          <AsleepBanner machine={agent.machine} />
          <FolderNoticeBanner agent={agent} />
          <SessionRequests agent={agent} />
          {agent.status === 'failed' ? (
            <div className="banner warn turn-failed" role="status">
              <div className="grow">
                <span>Its turn failed.</span>
                {agent.failure ? <small>{agent.failure}</small> : null}
              </div>
            </div>
          ) : null}
          {agent.command ? (
            <AgentTerminal agent={agent} key={id} />
          ) : (
            <Empty icon="terminal" title="No terminal here">
              This one was started as a conversation. Start a new agent to get one in its terminal.
            </Empty>
          )}
        </section>
        <div className="col aux ucol" inert={!utility}>
          <SideResizer
            label="Width of the utility island"
            width={width}
            limits={limits}
            column={column}
            save={setUtilityWidth}
          />
          <UtilityIsland agent={agent} />
        </div>
        <PanelPin />
        <div className="drop-edge" ref={wash} data-edge="" aria-hidden="true" />
      </div>
    </PaneAgent.Provider>
  );
}

interface Spot {
  agent: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function spotsOf(node: Panes, x = 0, y = 0, w = 1, h = 1): Spot[] {
  if ('agent' in node) return [{ agent: node.agent, x, y, w, h }];
  return node.dir === 'row'
    ? [...spotsOf(node.a, x, y, w / 2, h), ...spotsOf(node.b, x + w / 2, y, w / 2, h)]
    : [...spotsOf(node.a, x, y, w, h / 2), ...spotsOf(node.b, x, y + h / 2, w, h / 2)];
}

function placeOf({ x, y, w, h }: Spot): CSSProperties {
  const near = (at: number) => (at > 0.001 && at < 0.999 ? 'var(--gap) / 2' : '0px');
  return {
    left: `calc(${x * 100}% + ${near(x)})`,
    top: `calc(${y * 100}% + ${near(y)})`,
    width: `calc(${w * 100}% - ${near(x)} - ${near(x + w)})`,
    height: `calc(${h * 100}% - ${near(y)} - ${near(y + h)})`,
  };
}

export function AgentScreen({ id }: { id: string }) {
  const kept = useStore(ui, (state) => state.panes);
  const route = useStore(ui, (state) => state.route);
  const panes = useMemo(() => panesOf(kept, route) ?? { agent: id }, [kept, route, id]);
  const spots = spotsOf(panes);
  const together = spots.length > 1;
  return (
    <div className="panes">
      {spots.map((spot) => (
        <AgentPane
          key={spot.agent}
          id={spot.agent}
          corner={spot.x === 0 && spot.y === 0}
          together={together}
          place={placeOf(spot)}
        />
      ))}
    </div>
  );
}
