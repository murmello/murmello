import { Button, Icon } from '../kit.tsx';
import { domainWords, egressAnswers, HELD_WORDS } from '../model/sandbox.ts';
import type { Agent, EgressWait } from '../model/types.ts';
import { showTab } from '../model/ui.ts';
import { useSource } from '../world.tsx';

export function DomainRequest({ agent, asked }: { agent: Agent; asked: EgressWait }) {
  const source = useSource().sandbox;
  return (
    <section className="banner warn asks" aria-label={`${agent.name} wants to reach ${asked.host}`}>
      <Icon name="lock" />
      <div className="grow">
        <span>
          Wants to reach <b>{domainWords(asked)}</b>
        </span>
        <small>{HELD_WORDS}</small>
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
      </div>
    </section>
  );
}

export function SessionRequests({ agent }: { agent: Agent }) {
  const waiting = agent.waitingEgress ?? [];
  const asks = agent.waitingSandbox;
  if (!waiting.length && !asks) return null;
  return (
    <div className="session-asks">
      {waiting.map((asked) => (
        <DomainRequest agent={agent} asked={asked} key={asked.id} />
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
