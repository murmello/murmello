import { useEffect, useState } from 'react';
import { Answers, waitingOn, words } from '../agent/Chat.tsx';
import { Composer } from '../agent/Composer.tsx';
import { Button, cx, Empty, Face, Icon } from '../kit.tsx';
import { ago, agoWords, useNow } from '../lib/time.ts';
import { terminalTitle } from '../model/pane-tabs.ts';
import type { TerminalWait } from '../model/source.ts';
import type { Agent, Conversation, Question } from '../model/types.ts';
import { go, showTab, terminalTabOf, ui, viewOf } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';

/** One thing an agent waits on the person for: a question in its conversation, or a terminal whose program can't go
 *  on without them. An agent may have several. */
type Waiting = { key: string; agent: Agent; at: number } & (
  | { question: Question; terminal?: undefined }
  | { terminal: string; question?: undefined }
);

/** A terminal by its session's name: the agent's own, or one of its shells as its tab says it. */
export const terminalWords = (session: string) => (session === 'agent' ? 'Its own terminal' : terminalTitle(session));
const needWords: Record<NonNullable<TerminalWait['kind']>, string> = {
  permission: 'Its permission',
  question: 'An answer',
  auth: 'A sign-in',
};

/** Opens the terminal that waits: the agent's page, at its Terminal tab for a shell. */
function openTerminal(agent: string, session: string) {
  go({ screen: 'agent', agent });
  if (session !== 'agent') showTab(agent, terminalTabOf(viewOf(ui.get(), agent)));
}

/** What a question is about, in the one line a list has room for. */
function summary(question: Question) {
  return question.kind === 'ask' ? (
    <>
      Wants to run <span className="mono">{question.command}</span>
    </>
  ) : (
    question.title
  );
}

/** What the agent last said before it asked: why it is asking. */
function reason(conversation: Conversation | undefined, question: Question): string | null {
  const entries = conversation?.entries ?? [];
  const before = entries.slice(0, entries.indexOf(question)).reverse();
  const said = before.find((entry) => entry.kind === 'say');
  return said?.kind === 'say' ? said.text : null;
}

/** A shell that waits: what its program says, and the way to it. It is answered in the shell itself. */
function TerminalRequest({ agent, session, since }: { agent: Agent; session: string; since: number }) {
  const source = useSource();
  const now = useNow();
  const [said, setSaid] = useState<TerminalWait | null>(null);
  useEffect(() => {
    let current = true;
    void source.terminalWait(agent.id, session).then(
      (found) => {
        if (current) setSaid(found);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [source, agent.id, session]);
  const name = terminalWords(session);
  const words = [said?.title, said?.says].filter(Boolean).join(': ');
  return (
    <section className="isle grow" aria-label={`${agent.name}'s terminal`}>
      <header className="ih">
        <Face tint={agent.face} status={agent.status} agent={agent.id} size="lg" />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <Button kind="sec" small onClick={() => openTerminal(agent.id, session)}>
          Open the terminal
          <Icon name="arrow" size="sm" />
        </Button>
      </header>
      <div className="detail">
        <h1>{name} is waiting for you</h1>
        {words ? (
          <div className="say quote">
            <p>{words}</p>
          </div>
        ) : null}
        <dl className="kv">
          <dt>Where</dt>
          <dd>
            <span className="mono">{agent.folder}</span>
          </dd>
          {said?.kind ? (
            <>
              <dt>Needs</dt>
              <dd>{needWords[said.kind]}</dd>
            </>
          ) : null}
          <dt>Since</dt>
          <dd>{agoWords(since, now)}</dd>
        </dl>
        <div className="foot">
          <Icon name="terminal" />
          <span>A program in it can’t go on without you. Answer it in the terminal.</span>
        </div>
      </div>
    </section>
  );
}

function Request({ waiting }: { waiting: Waiting & { question: Question } }) {
  const { agent, question } = waiting;
  const now = useNow();
  const conversation = useWorld((world) => world.conversations[agent.id]);
  const why = reason(conversation, question);
  return (
    <section className="isle grow" aria-label={`${agent.name}'s request`}>
      <header className="ih">
        <Face tint={agent.face} status={agent.status} agent={agent.id} size="lg" />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <Button kind="sec" small onClick={() => go({ screen: 'agent', agent: agent.id })}>
          Open the conversation
          <Icon name="arrow" size="sm" />
        </Button>
      </header>
      <div className="detail" key={question.id}>
        <h1>{question.title}</h1>
        {question.kind === 'ask' ? <div className="code">{question.command}</div> : null}
        <dl className="kv">
          <dt>Where</dt>
          <dd>
            <span className="mono">{agent.folder}</span>
          </dd>
          <dt>Branch</dt>
          <dd>
            <span className="mono">{agent.branch}</span>
          </dd>
          <dt>Asked</dt>
          <dd>{agoWords(question.at, now)}</dd>
        </dl>
        {why ? (
          <div className="say quote">
            <p>{words(why)}</p>
          </div>
        ) : null}
        <Answers agent={agent.id} question={question} />
        <Composer agent={agent} working={false} placeholder="Or tell it what to do instead" plain />
        <div className="foot">
          <Icon name="lock" />
          <span>The agent waits for your answer before it goes on.</span>
        </div>
      </div>
    </section>
  );
}

/** Needs you: everything an agent is waiting on you for, the newest first. */
export function NeedsYou() {
  const now = useNow();
  const agents = useWorld((world) => world.agents);
  const conversations = useWorld((world) => world.conversations);
  const [picked, setPicked] = useState<string | null>(null);

  const waiting: Waiting[] = agents
    .flatMap((agent) => {
      const question = waitingOn(conversations[agent.id]);
      const asked: Waiting[] = question
        ? [{ key: `${agent.id}:${question.id}`, agent, at: question.at, question }]
        : [];
      const terminals: Waiting[] = (agent.waitingTerminals ?? []).map((each) => ({
        key: `${agent.id}:terminal:${each.session}`,
        agent,
        at: each.since ?? now,
        terminal: each.session,
      }));
      return [...asked, ...terminals];
    })
    .sort((a, b) => b.at - a.at);
  const chosen = waiting.find((each) => each.key === picked) ?? waiting[0] ?? null;

  return (
    <div className="isles">
      <section className="isle inbox" aria-label="Everything waiting for you">
        <header className="ih under-corner">
          <h2>Waiting for you</h2>
          {waiting.length ? <span className="chip">{waiting.length}</span> : null}
        </header>
        <div className="items">
          {waiting.map((each) => {
            return (
              <button
                type="button"
                className={cx('item', each === chosen && 'on')}
                aria-pressed={each === chosen}
                key={each.key}
                onClick={() => setPicked(each.key)}
              >
                <Face tint={each.agent.face} status={each.agent.status} agent={each.agent.id} size="lg" />
                <div className="grow">
                  <h3>
                    {each.agent.name}
                    <span className="grow" />
                    <small>{ago(each.at, now)}</small>
                  </h3>
                  <p>{each.question ? summary(each.question) : `${terminalWords(each.terminal)} is waiting for you`}</p>
                  <div className="meta">
                    <Icon name="folder" size="sm" />
                    {each.agent.folder.split('/').filter(Boolean).at(-1) ?? each.agent.folder}
                  </div>
                </div>
              </button>
            );
          })}
          {waiting.length ? null : <p className="none">Nothing is waiting for you.</p>}
        </div>
      </section>
      {chosen?.question ? (
        <Request waiting={chosen} key={chosen.key} />
      ) : chosen?.terminal ? (
        <TerminalRequest agent={chosen.agent} session={chosen.terminal} since={chosen.at} key={chosen.key} />
      ) : (
        <section className="isle grow" aria-label="Nothing to answer">
          <Empty icon="inbox" title="You're all caught up">
            When an agent needs an answer from you, or a program in one of its shells does, it shows up here.
          </Empty>
        </section>
      )}
    </div>
  );
}
