import { useEffect, useState } from 'react';
import { AgentTerminal } from '../agent/AgentTerminal.tsx';
import { AnswerList, Answers, waitingOn, words } from '../agent/Chat.tsx';
import { Composer } from '../agent/Composer.tsx';
import { AgentMark, Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { ago, agoWords, useNow } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { terminalTitle } from '../model/pane-tabs.ts';
import type { Access, RepositoryAnswer, RepositoryWait } from '../model/repositories.ts';
import { domainWords, egressAnswers, HELD_WORDS, type RepositoryAsks } from '../model/sandbox.ts';
import type { TerminalWait } from '../model/source.ts';
import type { Agent, Conversation, EgressWait, Question } from '../model/types.ts';
import { go, showTab, terminalTabOf, ui, viewOf } from '../model/ui.ts';
import { ApproveThere } from '../utility/ApproveThere.tsx';
import { ComputerPane } from '../utility/ComputerPane.tsx';
import { RepositoryRequest } from '../utility/RepositoryRequest.tsx';
import { homely } from '../window/worktrees.tsx';
import { useSource, useWorld } from '../world.tsx';

type Waiting = { key: string; agent: Agent; at: number } & (
  | { kind: 'question'; question: Question }
  | { kind: 'terminal'; terminal: string }
  | { kind: 'app'; app: string }
  | { kind: 'egress'; egress: EgressWait }
  | { kind: 'sandbox'; asks: RepositoryAsks }
  | { kind: 'repository'; repository: RepositoryWait }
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

function Request({ waiting }: { waiting: Extract<Waiting, { kind: 'question' }> }) {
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

function EgressRequest({ agent, asked }: { agent: Agent; asked: EgressWait }) {
  const source = useSource().sandbox;
  const now = useNow();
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
        <div className="code">{domainWords(asked)}</div>
        <dl className="kv">
          <dt>Where</dt>
          <dd>
            <span className="mono">{agent.folder}</span>
          </dd>
          <dt>Asked</dt>
          <dd>{agoWords(asked.since ?? now, now)}</dd>
        </dl>
        <AnswerList
          options={egressAnswers.map((each) => ({
            ...each,
            give: () => source.answer(agent.id, asked.id, each.key),
          }))}
        />
        <div className="foot">
          <Icon name="lock" />
          <span>{HELD_WORDS}</span>
        </div>
      </div>
    </section>
  );
}

function SandboxRequest({ agent, asks }: { agent: Agent; asks: RepositoryAsks }) {
  const source = useSource().sandbox;
  const here = agent.machine === 'this';
  const approve = () =>
    void source
      .approve(agent.id, asks.mark)
      .catch((error: unknown) =>
        toast(error instanceof Error ? error.message : 'It couldn’t be approved. Try again in a moment.'),
      );
  return (
    <section className="isle grow" aria-label={`What ${agent.name}’s repository asks for`}>
      <header className="ih">
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton icon="arrow" label="Open" onClick={() => go({ screen: 'agent', agent: agent.id })} />
      </header>
      <div className="detail">
        <h1>Its repository asks for more</h1>
        <RepositoryRequest asks={asks} />
        {here ? null : <ApproveThere agent={agent} />}
        <AnswerList
          options={[
            ...(here
              ? [
                  {
                    key: 'approve',
                    words: 'Approve',
                    about: 'For every agent in this repository, until the file asks for something else.',
                    give: approve,
                  },
                ]
              : []),
            {
              key: 'later',
              words: 'Not now',
              about: 'The agent works without it. Its Sandbox tab still shows how to approve it.',
              give: () => source.putOff(agent.id, asks.mark),
            },
          ]}
        />
      </div>
    </section>
  );
}

function MountRequest({ agent, asked }: { agent: Agent; asked: RepositoryWait }) {
  const source = useSource();
  const now = useNow();
  const around = shell();
  const [folder, setFolder] = useState(asked.folder);
  const [giving, setGiving] = useState(false);
  const known = folder ?? asked.origin;
  const writes = asked.access === 'rw';
  const answer = (given: RepositoryAnswer) => () => {
    if (giving) return;
    setGiving(true);
    source.repositories.answer(agent.id, asked.id, given).catch((error: unknown) => {
      setGiving(false);
      toast(error instanceof Error ? error.message : 'It couldn’t be answered. Try again in a moment.');
    });
  };
  const give = (access: Access) =>
    answer({ answer: 'yes', access, ...(folder && folder !== asked.folder ? { folder } : {}) });
  const choose = () =>
    void around?.chooseFolder(folder ?? agent.folder).then(
      (found) => found && setFolder(found),
      () => toast('The folder panel couldn’t be opened.'),
    );
  const read = {
    key: 'ro',
    words: writes ? 'Only let it read' : 'Let it read',
    about: 'It gets a copy it can’t change, and goes on without a restart.',
    give: give('ro'),
  };
  const write = {
    key: 'rw',
    words: 'Let it change it',
    about: 'It gets a copy on a branch of its own, and goes on without a restart.',
    give: give('rw'),
  };
  const no = {
    key: 'no',
    words: 'Don’t give it',
    about: 'It goes on without it, and isn’t asked about again for an hour.',
    give: answer({ answer: 'no' }),
  };
  return (
    <section className="isle grow" aria-label={`${agent.name} asks for the repository ${asked.asked}`}>
      <header className="ih">
        <AgentMark status={agent.status} agent={agent.id} />
        <h2>{agent.name}</h2>
        <span className="rt">{agent.runtime}</span>
        <span className="grow" />
        <IconButton icon="arrow" label="Open" onClick={() => go({ screen: 'agent', agent: agent.id })} />
      </header>
      <div className="detail">
        <h1>{writes ? 'Wants to change another repository' : 'Wants to read another repository'}</h1>
        <div className="code">{asked.asked}</div>
        <dl className="kv">
          <dt>It would get</dt>
          <dd className="gets">
            <span className="mono">{known ? homely(known) : 'None found by that name here'}</span>
            {around && agent.machine === 'this' ? (
              <Button kind="quiet" small onClick={choose}>
                {known ? 'Choose another' : 'Choose its folder'}
              </Button>
            ) : null}
          </dd>
          {asked.reason ? (
            <>
              <dt>Its reason</dt>
              <dd>{asked.reason}</dd>
            </>
          ) : null}
          <dt>Asked</dt>
          <dd>{agoWords(asked.since ?? now, now)}</dd>
        </dl>
        <AnswerList options={known ? (writes ? [write, read, no] : [read, write, no]) : [no]} />
        <div className="foot">
          <Icon name="lock" />
          <span>Nothing of it is in the agent’s reach until you answer.</span>
        </div>
      </div>
    </section>
  );
}

function WaitingSummary({ waiting }: { waiting: Waiting }) {
  switch (waiting.kind) {
    case 'question':
      return summary(waiting.question);
    case 'egress':
      return `Wants to reach ${domainWords(waiting.egress)}`;
    case 'sandbox':
      return 'Its repository asks for more';
    case 'repository':
      return `Asks for the repository ${waiting.repository.asked}`;
    case 'terminal':
      return `${terminalWords(waiting.terminal)} is waiting for you`;
    case 'app':
      return `Asks to use ${waiting.app}`;
  }
}

function Chosen({ waiting }: { waiting: Waiting }) {
  const { agent } = waiting;
  switch (waiting.kind) {
    case 'question':
      return <Request waiting={waiting} />;
    case 'egress':
      return <EgressRequest agent={agent} asked={waiting.egress} />;
    case 'sandbox':
      return <SandboxRequest agent={agent} asks={waiting.asks} />;
    case 'repository':
      return <MountRequest agent={agent} asked={waiting.repository} />;
    case 'app':
      return <AppRequest agent={agent} />;
    case 'terminal':
      return <TerminalRequest agent={agent} session={waiting.terminal} since={waiting.at} />;
  }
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
        ? [{ key: `${agent.id}:${question.id}`, agent, at: question.at, kind: 'question', question }]
        : [];
      const terminals: Waiting[] = (agent.waitingTerminals ?? []).map((each) => ({
        key: `${agent.id}:terminal:${each.session}`,
        agent,
        at: each.since ?? now,
        kind: 'terminal',
        terminal: each.session,
      }));
      const apps: Waiting[] =
        agent.computer?.state === 'asking'
          ? [{ key: `${agent.id}:computer`, agent, at: now, kind: 'app', app: agent.computer.app }]
          : [];
      const domains: Waiting[] = (agent.waitingEgress ?? []).map((each) => ({
        key: `${agent.id}:egress:${each.id}`,
        agent,
        at: each.since ?? now,
        kind: 'egress',
        egress: each,
      }));
      const asks: Waiting[] = agent.waitingSandbox
        ? [{ key: `${agent.id}:sandbox`, agent, at: now, kind: 'sandbox', asks: agent.waitingSandbox }]
        : [];
      const repositories: Waiting[] = (agent.waitingRepositories ?? []).map((each) => ({
        key: `${agent.id}:repository:${each.id}`,
        agent,
        at: each.since ?? now,
        kind: 'repository',
        repository: each,
      }));
      return [...apps, ...asked, ...domains, ...repositories, ...asks, ...terminals];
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
                    <WaitingSummary waiting={each} />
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
      {chosen ? (
        <Chosen waiting={chosen} key={chosen.key} />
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
