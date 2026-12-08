import { IconButton, WorkingMark } from '../kit.tsx';
import { type Aside, asides, dismissAside } from '../model/asides.ts';
import { useStore } from '../model/store.ts';
import { CopyText } from './CommandOutput.tsx';
import { Prose } from './Prose.tsx';

const none: Aside[] = [];

/** The side questions asked of an agent with `/btw`, at the foot of its conversation and apart from it: each a quiet
 *  card with the question, then its answer, the pods mark at work while it is awaited. Closed one by one; gone when the
 *  window reloads. */
export function Asides({ agent }: { agent: string }) {
  const asked = useStore(asides, (all) => all[agent] ?? none);
  if (!asked.length) return null;
  return (
    <div className="asides">
      {asked.map((aside) => (
        <section className="aside rise" key={aside.id} aria-label="By the way: a side question">
          <header>
            <b>By the way</b>
            <small>Not part of the conversation</small>
            <span className="grow" />
            {aside.answer ? <CopyText text={aside.answer} label="Copy the answer" /> : null}
            <IconButton icon="x" small label="Close" onClick={() => dismissAside(agent, aside.id)} />
          </header>
          <p className="aside-q">{aside.question}</p>
          {aside.answer === undefined ? (
            <p className="aside-wait">
              <WorkingMark size={14} />
              <span>Asking…</span>
            </p>
          ) : aside.answer === null ? (
            <p className="aside-wait">It couldn’t be answered.</p>
          ) : (
            <Prose text={aside.answer} agent={agent} />
          )}
        </section>
      ))}
    </div>
  );
}
