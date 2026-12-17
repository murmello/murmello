import { useEffect, useRef, useState } from 'react';
import { Button, Empty } from '../kit.tsx';
import { AGENT_TERMINAL, listenFor, takeFirstWords } from '../model/agent-terminal.ts';
import type { TerminalLink } from '../model/source.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { setDraft, ui } from '../model/ui.ts';
import { type Live, start, tie } from '../utility/TerminalPane.tsx';
import { useSource } from '../world.tsx';

const SUBMIT_AFTER = 400;
const SPEAK_ANYWAY_AFTER = 6000;

const pasted = (words: string) => (words.includes('\n') ? `\x1b[200~${words}\x1b[201~` : words);

function say(link: TerminalLink, words: string): void {
  link.send(pasted(words));
  window.setTimeout(() => link.send('\r'), SUBMIT_AFTER);
}

export function AgentTerminal({ agent }: { agent: Agent }) {
  const source = useSource();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [opening, setOpening] = useState(0);
  const tied = useRef(0);
  const linked = useRef<TerminalLink | null>(null);
  const claim = useRef(() => {});
  const draft = useStore(ui, (state) => state.drafts[agent.id] ?? '');

  useEffect(() => {
    if (!host.current) return;
    let left = false;
    start(host.current, '').then(
      (made) => {
        if (left) return made.dispose();
        live.current = made;
        made.focus();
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
    setEnded(null);
    const link = source.connectTerminal(agent.id, AGENT_TERMINAL, made.size(), true);
    linked.current = link;
    const untie = tie(made, link, (why) => setEnded(why), tied.current++ > 0);
    const unheeded = listenFor(agent.id, (words, submit) => (submit ? say(link, words) : link.send(pasted(words))));
    const speak = () => {
      const words = takeFirstWords(agent.id);
      if (words) say(link, words);
    };
    const anyway = window.setTimeout(speak, SPEAK_ANYWAY_AFTER);
    const unheard = link.onStatus((now) => {
      if (now?.state === 'idle' || now?.state === 'done') speak();
    });
    const mine = () => {
      const { cols, rows } = made.size();
      link.resize(cols, rows);
    };
    claim.current = mine;
    window.addEventListener('focus', mine);
    return () => {
      window.clearTimeout(anyway);
      window.removeEventListener('focus', mine);
      unheard();
      unheeded();
      untie();
      linked.current = null;
      claim.current = () => {};
    };
  }, [opening]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: typed once the terminal is open, and again for each new draft
  useEffect(() => {
    if (!draft || !linked.current) return;
    linked.current.send(pasted(draft));
    setDraft(agent.id, '');
    live.current?.focus();
  }, [draft, opening]);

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
      <div className="thost" ref={host} />
      {ended !== null && (
        <div className="tnote" role="status">
          <p>{ended}</p>
          <Button kind="sec" small onClick={() => setOpening((count) => count + 1)}>
            Open again
          </Button>
        </div>
      )}
    </div>
  );
}
