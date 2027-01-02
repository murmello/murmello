import { useEffect, useState } from 'react';
import { AgentTerminal } from '../agent/AgentTerminal.tsx';
import { AnswerList, Answers, waitingOn, words } from '../agent/Chat.tsx';
import { Composer } from '../agent/Composer.tsx';
import { AgentMark, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { ago, agoWords, useNow } from '../lib/time.ts';
import { terminalTitle } from '../model/pane-tabs.ts';
import type { TerminalWait } from '../model/source.ts';
import type { Agent, Conversation, EgressAnswer, EgressWait, Question } from '../model/types.ts';
import { go, showTab, terminalTabOf, ui, viewOf } from '../model/ui.ts';
import { ComputerPane } from '../utility/ComputerPane.tsx';
import { useSource, useWorld } from '../world.tsx';

type Waiting = { key: string; agent: Agent; at: number } & (
  | { question: Question; terminal?: undefined; app?: undefined; egress?: undefined }
  | { terminal: string; question?: undefined; app?: undefined; egress?: undefined }
  | { app: string; question?: undefined; terminal?: undefined; egress?: undefined }
  | { egress: EgressWait; question?: undefined; terminal?: undefined; app?: undefined }
);

export const terminalWords = (session: string) => (session === 'agent' ? 'Its own terminal' : terminalTitle(session));
const needWords: Record<NonNullable<TerminalWait['kind']>, string> = {
  permission: 'Its permission',
  question: 'An answer',
  auth: 'A sign-in',
};

function openTerminal(agent: string, session: string) {
  go({ screen: 'agent', agent });
  if (session !== 'agent') showTab(agent, terminalTabOf(viewOf(ui.get(), agent)));
}

function summary(question: Question) {
  return question.kind === 'ask' ? (
    <>
      Wants to run <span className="mono">{question.command}</span>
    </>
  ) : (
    question.title
  );
}

function reason(conversation: Conversation | undefined, question: Question): string | null {
  const entries = conversation?.entries ?? [];
  const before = entries.slice(0, entries.indexOf(question)).reverse();
  const said = before.find((entry) => entry.kind === 'say');
  return said?.kind === 'say' ? said.text : null;
}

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
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton icon="arrow" label="Open" onClick={() => openTerminal(agent.id, session)} />
      </header>
      <div className="waits">
        <b>{name} is waiting for you</b>
        {words ? <span className="clip">{words}</span> : null}
        <span className="grow" />
        <small>{[said?.kind ? needWords[said.kind] : null, agoWords(since, now)].filter(Boolean).join(' · ')}</small>
      </div>
      <AgentTerminal agent={agent} terminal={session} beside />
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
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton icon="arrow" label="Open" onClick={() => go({ screen: 'agent', agent: agent.id })} />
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

function AppRequest({ agent }: { agent: Agent }) {
  return (
    <section className="isle uisle grow app-request" aria-label={`${agent.name} asks to use an app`}>
      <header className="ih">
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton
          icon="arrow"
          label="Open"
          onClick={() => {
            go({ screen: 'agent', agent: agent.id });
            showTab(agent.id, 'computer');
          }}
        />
      </header>
      <div className="t-computer">
        <ComputerPane agent={agent} showing />
      </div>
    </section>
  );
}

const domain = (asked: EgressWait) =>
  asked.port === 443 || asked.port === 80 ? asked.host : `${asked.host}:${asked.port}`;

function EgressRequest({ agent, asked }: { agent: Agent; asked: EgressWait }) {
  const source = useSource();
  const now = useNow();
  const answer = (given: EgressAnswer) => () => source.answerEgress(agent.id, asked.id, given);
  return (
    <section className="isle grow" aria-label={`${agent.name} asks to reach ${asked.host}`}>
      <header className="ih">
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton icon="arrow" label="Open" onClick={() => go({ screen: 'agent', agent: agent.id })} />
      </header>
      <div className="detail">
        <h1>Wants to reach a new domain</h1>
        <div className="code">{domain(asked)}</div>
        <dl className="kv">
          <dt>Where</dt>
          <dd>
            <span className="mono">{agent.folder}</span>
          </dd>
          <dt>Asked</dt>
          <dd>{agoWords(asked.since ?? now, now)}</dd>
        </dl>
        <AnswerList
          options={[
            {
              key: 'hour',
              words: 'Allow for an hour',
              about: 'It goes on now, and asks again after that.',
              give: answer('hour'),
            },
            {
              key: 'always',
              words: 'Always allow for this agent',
              about: 'It goes on now, and from now on without asking.',
              give: answer('always'),
            },
            {
              key: 'no',
              words: 'Don’t allow',
              about: 'The request fails, and isn’t asked about again for an hour.',
              give: answer('no'),
            },
          ]}
        />
        <div className="foot">
          <Icon name="lock" />
          <span>The request is held until you answer, for an hour at most.</span>
        </div>
      </div>
    </section>
  );
}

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
      const apps: Waiting[] =
        agent.computer?.state === 'asking'
          ? [{ key: `${agent.id}:computer`, agent, at: now, app: agent.computer.app }]
          : [];
      const domains: Waiting[] = (agent.waitingEgress ?? []).map((each) => ({
        key: `${agent.id}:egress:${each.id}`,
        agent,
        at: each.since ?? now,
        egress: each,
      }));
      return [...apps, ...asked, ...domains, ...terminals];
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
                <AgentMark status={each.agent.status} agent={each.agent.id} />
                <div className="grow">
                  <h3>
                    {each.agent.name}
                    <span className="grow" />
                    <small>{ago(each.at, now)}</small>
                  </h3>
                  <p>
                    {each.question
                      ? summary(each.question)
                      : each.egress
                        ? `Wants to reach ${domain(each.egress)}`
                        : each.terminal !== undefined
                          ? `${terminalWords(each.terminal)} is waiting for you`
                          : `Asks to use ${each.app}`}
                  </p>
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
      ) : chosen?.egress ? (
        <EgressRequest agent={chosen.agent} asked={chosen.egress} key={chosen.key} />
      ) : chosen?.app !== undefined ? (
        <AppRequest agent={chosen.agent} key={chosen.key} />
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
