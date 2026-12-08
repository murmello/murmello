import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Button, cx, Empty, Face, IconButton } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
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
  toggleInfo,
  UTILITY,
  ui,
  viewOf,
} from '../model/ui.ts';
import { askToDeleteEnded, startAgain } from '../screens/Ending.tsx';
import { UtilityIsland } from '../utility/UtilityIsland.tsx';
import { PaneAgent, PanelPin, PanelRoom } from '../window/PanelButton.tsx';
import { useSource, useWorld } from '../world.tsx';
import { AgentMenu } from './AgentMenu.tsx';
import { AgentName } from './AgentName.tsx';
import { Chat } from './Chat.tsx';
import { Composer } from './Composer.tsx';
import { FolderNoticeBanner } from './FolderNotice.tsx';
import { IssueDrop } from './IssueDrop.tsx';
import { ReplyOver } from './ReplyOver.tsx';

const empty: Conversation = { entries: [], working: null };

/** The widest the utility island may be in a stage this wide, the conversation keeping its room. */
export const widest = (stage: number, gap: number): number => widestSide(stage, gap, UTILITY);

/** An archived agent's page: its conversation as it was, read without starting it, when it is removed, and Start to
 *  run it again. One that was deleted is gone. */
function EndedScreen({ id }: { id: string }) {
  const source = useSource();
  const ended = useWorld((world) => world.ended.find((each) => each.id === id));
  const conversation = useWorld((world) => world.conversations[id]);
  const [starting, setStarting] = useState(false);
  const now = useNow();
  useEffect(() => {
    if (ended) source.readLog(id).catch(() => toast('Its conversation couldn’t be read.'));
  }, [source, id, ended]);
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
      <section className="isle grow talk" aria-label={`Conversation with ${ended.name}, archived`}>
        <header className="ih under-corner">
          <Face tint={ended.face} asleep size="lg" />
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
        <Chat agent={id} conversation={conversation ?? empty} key={id} />
      </section>
    </div>
  );
}

/** A utility island in a pane beside others may narrow further, so the conversation keeps its room. */
const SHARED = { ...UTILITY, min: 240 } as const;

/** The side of a box a point is nearest, as a fraction across and down it. */
function edgeAt(x: number, y: number): Edge {
  const across = Math.min(x, 1 - x);
  const down = Math.min(y, 1 - y);
  if (across < down) return x < 0.5 ? 'left' : 'right';
  return y < 0.5 ? 'top' : 'bottom';
}

/**
 * One agent's pane: its conversation and its own utility island, as wide as the person dragged it. An agent dragged
 * from the sidebar over it shows where it would open, the half of the pane nearest the pointer, and dropped there,
 * splits the pane with it. An issue dragged from an Issues tab is dropped on its conversation (`IssueDrop`). With
 * others beside it, its head can close it.
 */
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
  // Until its conversation has said anything, it is drawn empty.
  const conversation = useWorld((world) => world.conversations[id]) ?? empty;
  const utility = useStore(ui, (state) => panelShown(state, id));
  const full = useStore(ui, (state) => state.utilityFull && state.route.screen === 'agent' && state.route.agent === id);
  const width = useStore(ui, (state) => state.utilityWidth);
  const info = useStore(ui, (state) => viewOf(state, id).info);
  const limits = together ? SHARED : UTILITY;
  const column = useSideColumn(width, limits, setUtilityWidth);
  // Where a dragged agent would open is drawn straight onto the wash, never through the page: a drag draws nothing
  // else again.
  const wash = useRef<HTMLDivElement>(null);
  const aim = (at: Edge | null) => {
    const node = wash.current;
    if (!node || node.dataset.edge === (at ?? '')) return;
    if (at && !node.dataset.edge) {
      // Shown afresh, it starts on its half rather than gliding there from the last one.
      node.classList.add('still');
      node.dataset.edge = at;
      void node.offsetWidth;
      node.classList.remove('still');
    } else node.dataset.edge = at ?? '';
  };
  // A drag ended anywhere (dropped elsewhere, or let go with Escape) takes the wash away.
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
  // One that ended or went away while beside others leaves its place to them.
  useEffect(() => {
    if (!agent && together) closePane(id);
  }, [agent, together, id]);

  if (!agent) return together ? null : <EndedScreen id={id} />;

  const working = agent.status === 'working';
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
        // Named for the screen's pictures of it when panes open and close (`glided`): one name an agent.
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
        <section className="isle grow talk" aria-label={`Conversation with ${agent.name}`}>
          {/* At full size the tabs' island is alone on the pane, and its head is the one under the window's corner. */}
          <header className={cx('ih', corner && !full && 'under-corner')}>
            <Face tint={agent.face} status={agent.status} agent={agent.id} size="lg" />
            <AgentName agent={agent} />
            <span className="grow" />
            <IconButton
              icon="info"
              label="Info about this agent"
              keys={shortcut('I')}
              on={info && utility}
              aria-pressed={info && utility}
              onClick={() => toggleInfo(id)}
            />
            <AgentMenu agent={agent} alone />
            {together ? <IconButton icon="x" label="Close this pane" onClick={() => closePane(id)} /> : null}
            <PanelRoom />
          </header>
          <FolderNoticeBanner agent={agent} />
          <ReplyOver>
            {/* A view of its own for each agent: where the last one was scrolled to and which of its entries were
                new don't carry into this one, which opens at its end. */}
            <Chat agent={id} conversation={conversation} key={id} />
            <Composer agent={agent} working={working} />
            <IssueDrop agent={agent} />
          </ReplyOver>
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

/** Where each agent's pane lies in the space, as fractions of it, from the top left. */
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

/** A spot as a pane's place: its share of the space, less half the gap on each side it shares with another. */
function placeOf({ x, y, w, h }: Spot): CSSProperties {
  const near = (at: number) => (at > 0.001 && at < 0.999 ? 'var(--gap) / 2' : '0px');
  return {
    left: `calc(${x * 100}% + ${near(x)})`,
    top: `calc(${y * 100}% + ${near(y)})`,
    width: `calc(${w * 100}% - ${near(x)} - ${near(x + w)})`,
    height: `calc(${h * 100}% - ${near(y)} - ${near(y + h)})`,
  };
}

/**
 * An agent's page: its pane alone, or beside the agents dragged next to it. Every pane is laid in one space by its
 * place, the same pane whatever the split around it, so nothing in a pane is made again when the split changes, and
 * the screen glides each to its new place (`glided`). Only the top left one's head lies under the window's corner.
 */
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
