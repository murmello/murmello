import { useEffect, useRef, useState } from 'react';
import { cx, Empty } from '../kit.tsx';
import { AGENT_TERMINAL } from '../model/agent-terminal.ts';
import { noteLost } from '../model/lost-sessions.ts';
import type { TerminalLink } from '../model/source.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { setDraft, ui } from '../model/ui.ts';
import { type Closed, ClosedNote, type Live, start, tie, useReopening } from '../utility/TerminalPane.tsx';
import { useTerminalFiles } from '../utility/terminal-files.ts';
import { useReached, useSource } from '../world.tsx';
import { IssueDrop } from './IssueDrop.tsx';

export function AgentTerminal({
  agent,
  terminal = AGENT_TERMINAL,
  beside = false,
}: {
  agent: Agent;
  terminal?: string;
  beside?: boolean;
}) {
  const source = useSource();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState<Closed | null>(null);
  const [opening, setOpening] = useState(0);
  const reached = useReached(agent.machine);
  const reopening = useReopening(live, reached, setOpening, setEnded);
  const tied = useRef(0);
  const lost = !beside && ended?.lost === true;
  useEffect(() => (lost ? noteLost(agent.id) : undefined), [lost, agent.id]);
  const linked = useRef<TerminalLink | null>(null);
  const claim = useRef(() => {});
  const { over, takes } = useTerminalFiles(agent, live);
  const draft = useStore(ui, (state) => state.drafts[agent.id] ?? '');

  useEffect(() => {
    if (!host.current) return;
    let left = false;
    start(host.current, '').then(
      (made) => {
        if (left) return made.dispose();
        live.current = made;
        setOpening((count) => count + 1);
      },
      () => setFailed(true),
    );
    return () => {
      left = true;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tied again only when the screen is opened again
  useEffect(() => {
    const made = live.current;
    if (!opening || !made) return;
    const again = tied.current++ > 0;
    if (!beside && !again) made.focus();
    const link = source.connectTerminal(agent.id, terminal, made.size());
    linked.current = link;
    const untie = tie(made, link, reopening, again);
    const mine = () => {
      const { cols, rows } = made.size();
      link.resize(cols, rows);
    };
    claim.current = mine;
    window.addEventListener('focus', mine);
    return () => {
      window.removeEventListener('focus', mine);
      untie();
      linked.current = null;
      claim.current = () => {};
    };
  }, [opening]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: typed once the terminal is open, and again for each new draft
  useEffect(() => {
    if (beside || !draft || !reopening.takes || !linked.current) return;
    if (draft.includes('\n')) live.current?.paste(draft);
    else linked.current.send(draft);
    setDraft(agent.id, '');
    live.current?.focus();
  }, [draft, reopening.takes]);

  useEffect(
    () => () => {
      live.current?.dispose();
      live.current = null;
    },
    [],
  );

  if (failed) {
    return (
      <Empty icon="terminal" title="The terminal couldn't be loaded">
        Open this agent again.
      </Empty>
    );
  }
  return (
    <div
      className="tscreen runtime"
      onPointerDown={() => {
        live.current?.focus();
        claim.current();
      }}
    >
      <div className={cx('thost', over && 'over')} ref={host} {...takes} />
      {beside ? null : <IssueDrop agent={agent} />}
      <ClosedNote ended={ended} reached={reached} openAgain={reopening.openAgain} />
    </div>
  );
}
