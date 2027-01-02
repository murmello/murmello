import { Button, Icon } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { unsentWords } from '../model/fleet.ts';
import { domainWords, egressAnswers, HELD_WORDS } from '../model/sandbox.ts';
import type { Agent, EgressWait, HeldTask } from '../model/types.ts';
import { go, showTab } from '../model/ui.ts';
import { useSource } from '../world.tsx';

const OWNER_WORDS = 'It waits for the session’s owner to answer.';

export function DomainRequest({ agent, asked }: { agent: Agent; asked: EgressWait }) {
  const source = useSource().sandbox;
  return (
    <section className="banner warn asks" aria-label={`${agent.name} wants to reach ${asked.host}`}>
      <Icon name="lock" />
      <div className="grow">
        <span>
          Wants to reach <b>{domainWords(asked)}</b>
        </span>
        <small>{agent.guest ? OWNER_WORDS : HELD_WORDS}</small>
        {agent.guest ? null : (
          <div className="asks-answers">
            {egressAnswers.map(({ key, words, about }, at) => (
              <Button
                kind={at ? 'quiet' : 'sec'}
                small
                key={key}
                data-tip={about}
                onClick={() => source.answer(agent.id, asked.id, key)}
              >
                {words}
              </Button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function HeldTaskBanner({ task, starting = false }: { task: HeldTask; starting?: boolean }) {
  const first = task.text.trim().split('\n')[0] ?? '';
  return (
    <section className="banner warn asks" aria-label={task.unsent ? 'Its task wasn’t sent' : 'Its task waits'}>
      <Icon name="terminal" />
      <div className="grow">
        <span>
          {task.unsent ? (
            'Your task wasn’t sent'
          ) : task.asks ? (
            <>It asks first: {task.asks}</>
          ) : starting ? (
            'It is still starting'
          ) : (
            'It asks you something first'
          )}
        </span>
        <small>
          {task.unsent
            ? unsentWords(task.unsent)
            : starting
              ? 'Your task is sent by itself once it is ready.'
              : 'Answer in its terminal. Your task is sent by itself after that.'}
        </small>
        <small className="held-task">{first}</small>
        {task.unsent ? (
          <div className="asks-answers">
            <Button
              kind="sec"
              small
              onClick={() => void navigator.clipboard.writeText(task.text).then(() => toast('Task copied.'))}
            >
              Copy the task
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function SessionRequests({ agent }: { agent: Agent }) {
  const waiting = agent.waitingEgress ?? [];
  const repositories = agent.waitingRepositories ?? [];
  const asks = agent.guest ? undefined : agent.waitingSandbox;
  const task = agent.heldTask;
  if (!waiting.length && !repositories.length && !asks && !task) return null;
  return (
    <div className="session-asks">
      {task ? <HeldTaskBanner task={task} starting={!task.asks && agent.status !== 'needs-you'} /> : null}
      {waiting.map((asked) => (
        <DomainRequest agent={agent} asked={asked} key={asked.id} />
      ))}
      {repositories.map((each) => (
        <section className="banner warn asks" aria-label={`${agent.name} asks for ${each.asked}`} key={each.id}>
          <Icon name="folder" />
          <div className="grow">
            <span>
              {each.access === 'rw' ? 'Wants to change' : 'Wants to read'} <b>{each.asked}</b>
            </span>
            <small>{agent.guest ? OWNER_WORDS : (each.reason ?? 'It can’t reach it until you answer.')}</small>
            {agent.guest ? null : (
              <div className="asks-answers">
                <Button kind="sec" small onClick={() => go({ screen: 'needs-you' })}>
                  Answer in Needs you
                </Button>
              </div>
            )}
          </div>
        </section>
      ))}
      {asks ? (
        <section className="banner warn asks" aria-label="Its repository asks for more">
          <Icon name="lock" />
          <div className="grow">
            <span>Its repository asks for more than a sandbox gives</span>
            <small>Until you approve it, the agent works without it.</small>
            <div className="asks-answers">
              <Button kind="sec" small onClick={() => showTab(agent.id, 'sandbox')}>
                See what it asks for
              </Button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
