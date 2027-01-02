import { useEffect, useState } from 'react';
import { DomainRequest } from '../agent/Requests.tsx';
import { Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { agoWords, useNow } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { domainsAbout, domainWords, type Egress, type SandboxReading, standingWords } from '../model/sandbox.ts';
import type { Agent, McpServerView } from '../model/types.ts';
import { openCommand } from '../model/ui.ts';
import { useLimits } from '../screens/limits.ts';
import { useSource, useWorld } from '../world.tsx';
import { ApproveThere } from './ApproveThere.tsx';
import { LeadsOthers } from './LeadsOthers.tsx';
import { LinkedAgents } from './LinkedAgents.tsx';
import { RepositoryRequest } from './RepositoryRequest.tsx';
import { Section } from './SandboxSection.tsx';

const LOOKS_AGAIN = 3000;
const ASKED_SHOWN = 10;
const SERVERS_WAIT = 8000;

const complain = (error: unknown) =>
  toast(error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.');

const serverWords: Record<string, string> = {
  connected: 'Connected',
  pending: 'Connecting…',
  'needs-auth': 'Needs sign-in',
  failed: 'Couldn’t connect',
  disabled: 'Off',
};

function Allowed({
  egress,
  machine,
  remove,
}: {
  egress: Egress;
  machine: string;
  remove: ((domain: string) => void) | null;
}) {
  const { limits, whose } = useLimits(machine);
  const about = domainsAbout(egress.allow, limits, whose);
  return (
    <Section title="Allowed domains" {...(about ? { about } : {})}>
      {egress.allow.length ? (
        <ul className="sb-rows">
          {egress.allow.map((domain) => (
            <li key={domain}>
              <span className="mono grow clip">{domain === '*' ? 'Any domain' : domain}</span>
              {remove ? (
                <IconButton icon="x" small label={`Stop allowing ${domain}`} onClick={() => remove(domain)} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {egress.own.length ? (
        <div className="sb-own">
          <small>Needed by its own program</small>
          <p className="mono">{egress.own.join(', ')}</p>
        </div>
      ) : null}
    </Section>
  );
}

function AskedFor({ egress }: { egress: Egress }) {
  const now = useNow();
  const [all, setAll] = useState(false);
  const shown = all ? egress.asked : egress.asked.slice(0, ASKED_SHOWN);
  return (
    <Section
      title="Asked for"
      about={
        egress.asked.length
          ? 'Since the engine started. Logs and updates coding agents send elsewhere are refused without asking you.'
          : 'Nothing since the engine started.'
      }
    >
      <ul className="sb-rows">
        {shown.map((each) => (
          <li key={`${each.host}:${each.port}`}>
            <span className={cx('sb-answer', each.allowed && 'yes')}>
              <Icon name={each.allowed ? 'check' : 'x'} size="sm" />
              {each.allowed ? 'Allowed' : 'Refused'}
            </span>
            <span className="mono grow clip" data-tip={domainWords(each)}>
              {domainWords(each)}
            </span>
            <small>
              {each.times > 1 ? `${each.times} times · ` : ''}
              {agoWords(each.last ?? now, now)}
            </small>
          </li>
        ))}
      </ul>
      {egress.asked.length > ASKED_SHOWN ? (
        <Button kind="quiet" small onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${egress.asked.length}`}
        </Button>
      ) : null}
    </Section>
  );
}

function Servers({ agent, servers }: { agent: string; servers: McpServerView[] }) {
  return (
    <>
      <ul className="sb-rows">
        {servers.map((server) => (
          <li key={server.name}>
            <span className="grow clip">{server.name}</span>
            <small>
              {server.status === 'connected' && server.tools !== undefined
                ? `${server.tools} tool${server.tools === 1 ? '' : 's'}`
                : (serverWords[server.status] ?? server.status)}
            </small>
          </li>
        ))}
      </ul>
      <Button kind="quiet" small onClick={() => openCommand(agent, 'mcp')}>
        Manage
      </Button>
    </>
  );
}

function ToolServers({ agent, showing }: { agent: Agent; showing: boolean }) {
  const source = useSource();
  const servers = useWorld((world) => world.conversations[agent.id]?.mcp);
  const lists = useWorld((world) => world.conversations[agent.id]?.listsMcp ?? false);
  const inTerminal = !!agent.command;
  const [late, setLate] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again as the agent starts
  useEffect(() => {
    if (!showing || !lists || inTerminal) return;
    setLate(false);
    source.askMcp?.(agent.id);
    const wait = window.setTimeout(() => setLate(true), SERVERS_WAIT);
    return () => window.clearTimeout(wait);
  }, [source, agent.id, agent.status, showing, lists, inTerminal]);
  const about = inTerminal
    ? 'Murmello can’t list the tool servers this program uses.'
    : !lists
      ? 'This agent can’t say which it has yet.'
      : !servers
        ? late
          ? 'It can say which it has once it’s working.'
          : 'Reading…'
        : servers.length
          ? undefined
          : 'None.';
  return (
    <Section title="Tool servers" {...(about ? { about } : {})}>
      {servers?.length && !inTerminal ? <Servers agent={agent.id} servers={servers} /> : null}
    </Section>
  );
}

function Body({
  agent,
  reading,
  showing,
  again,
}: {
  agent: Agent;
  reading: SandboxReading;
  showing: boolean;
  again: () => Promise<void>;
}) {
  const source = useSource().sandbox;
  const [sending, setSending] = useState(false);
  const here = agent.machine === 'this';
  const { egress, confinement } = reading;
  const { asks, problem } = confinement;
  const standing = standingWords(confinement, !!agent.command, egress.on);
  const change = (work: Promise<void>) => {
    setSending(true);
    void work
      .catch(complain)
      .then(again)
      .finally(() => setSending(false));
  };
  return (
    <div className="sb-body">
      <header className={cx('sb-head', confinement.on && 'on')}>
        <span className="tile">
          <Icon name="lock" size="lg" />
        </span>
        <div className="grow">
          <h3>{standing.title}</h3>
          <p>{standing.about}</p>
        </div>
      </header>
      {problem ? (
        <div className="banner warn" role="status">
          <div className="grow">
            <span>It can’t start until this is fixed.</span>
            <small>{problem}</small>
          </div>
        </div>
      ) : null}
      {agent.waitingEgress?.map((asked) => (
        <DomainRequest agent={agent} asked={asked} key={asked.id} />
      ))}
      {asks ? (
        <Section title="Its repository asks for more">
          <RepositoryRequest asks={asks} />
          {asks.approved ? (
            <span className="sb-answer yes">
              <Icon name="check" size="sm" />
              Approved
            </span>
          ) : !here ? (
            <ApproveThere agent={agent} />
          ) : (
            <div className="asks-answers">
              <Button kind="pri" small disabled={sending} onClick={() => change(source.approve(agent.id, asks.mark))}>
                Approve
              </Button>
              <small>For every agent in this repository, until the file asks for something else.</small>
            </div>
          )}
        </Section>
      ) : null}
      {egress.on ? (
        <>
          <Allowed
            egress={egress}
            machine={agent.machine}
            remove={here ? (domain) => change(source.disallow(agent.id, domain)) : null}
          />
          <AskedFor egress={egress} />
          <Section
            title="Secrets"
            about={
              egress.secrets.length
                ? 'The engine puts these on its requests. The agent never sees their values.'
                : 'None are put on its requests.'
            }
          >
            <ul className="sb-rows">
              {egress.secrets.map((name) => (
                <li key={name}>
                  <span className="mono grow clip">{name}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      ) : null}
      <LinkedAgents agent={agent} confined={confinement.on} sending={sending} change={change} />
      <LeadsOthers agent={agent} />
      <ToolServers agent={agent} showing={showing} />
    </div>
  );
}

export function SandboxPane({ agent, showing }: { agent: Agent; showing: boolean }) {
  const source = useSource().sandbox;
  const { value, problem, again } = useKept(`sandbox:${agent.id}`, () => source.read(agent.id));
  const waiting = agent.waitingEgress?.map((each) => each.id).join() ?? '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again as what it waits for changes
  useEffect(() => {
    if (!showing) return;
    void again();
    const often = window.setInterval(() => document.visibilityState === 'visible' && void again(), LOOKS_AGAIN);
    return () => window.clearInterval(often);
  }, [again, showing, waiting]);
  return (
    <div className="pane p-sandbox" role="tabpanel" aria-label="Sandbox">
      {value ? (
        <Body agent={agent} reading={value} showing={showing} again={again} />
      ) : problem ? (
        <Empty icon="lock" title="Its sandbox couldn’t be read">
          {problem}
        </Empty>
      ) : (
        <p className="is-quiet">Reading…</p>
      )}
    </div>
  );
}
