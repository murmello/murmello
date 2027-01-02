import type { RemoteLevel } from '@murmello/client';
import { type ReactNode, useEffect, useState } from 'react';
import type { NetworkCheck } from '../../shell/bridge.ts';
import { engineOf } from '../engine/client.ts';
import { holdTunnel, joinTunnel, leaveTunnel, liftLimits, readLimits, readTunnel } from '../engine/cloud.ts';
import { Button, State, type Tone } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import {
  CloudProblem,
  codeHost,
  codeIn,
  hostOf,
  type Joined,
  type Limits,
  problemWords,
  sandboxLimit,
  type Tunnel,
} from '../model/cloud.ts';
import { useKept } from '../model/kept.ts';
import { useWorld } from '../world.tsx';
import { Ask } from './Ask.tsx';
import { RemoteAccess, remoteLevels } from './Machines.tsx';

const LOOKS_AGAIN = 3000;
const LONGEST_NAME = 100;
const LEVEL = 'remote-access\nthis';

const words = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.';

const shown: Record<Joined['state'], { says: string; tone: Tone }> = {
  connecting: { says: 'Connecting', tone: 'working' },
  connected: { says: 'Connected', tone: 'done' },
  held: { says: 'Held', tone: 'off' },
  removed: { says: 'Not connected', tone: 'failed' },
  replaced: { says: 'Not connected', tone: 'failed' },
};
const stateOf = ({ state, problem }: Joined) =>
  state === 'connecting' && problem ? { says: 'Reconnecting', tone: 'working' as Tone } : shown[state];

function Row({
  name,
  title,
  detail,
  children,
}: {
  name: string;
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li>
      <span className="k">{name}</span>
      <span className="grow said">
        <b>{title}</b>
        {detail ? <small>{detail}</small> : null}
      </span>
      {children}
    </li>
  );
}

const ABOUT_NETWORK = ['Proxy', 'Certificates', 'Connections'];

function NetworkFindings({ found }: { found: NetworkCheck[] | null }) {
  if (!found) return <p className="lede">Your network couldn’t be checked. Try again in a moment.</p>;
  const wrong = found.filter((each) => each.state !== 'ok' && ABOUT_NETWORK.includes(each.about));
  if (!wrong.length)
    return (
      <p className="lede">
        Nothing else on your network is in the way. The server itself may be down, or the code may be for another one.
      </p>
    );
  return (
    <ul className="list rows form">
      {wrong.map((each) => (
        <Row key={each.said} name={each.about} title={each.said} detail={each.fix ? `${each.fix}.` : null} />
      ))}
    </ul>
  );
}

function CheckNetwork() {
  const [checking, setChecking] = useState(false);
  const [found, setFound] = useState<NetworkCheck[] | null | undefined>(undefined);
  const check = async () => {
    setChecking(true);
    const outcome = await shell()?.machines.checkNetwork();
    setFound(outcome && 'done' in outcome ? outcome.done : null);
    setChecking(false);
  };
  return (
    <div className="cloud-network" aria-live="polite">
      <div className="row-gap">
        <span className="grow">
          {checking
            ? 'Checking the proxy, the certificates and the connections. This can take a minute.'
            : 'A company’s proxy or its certificates can be in the way.'}
        </span>
        <Button kind="sec" small disabled={checking} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Check my network'}
        </Button>
      </div>
      {found === undefined || checking ? null : <NetworkFindings found={found} />}
    </div>
  );
}

const ranked = remoteLevels.map((each) => each.id);
const startsAt = (level: RemoteLevel): RemoteLevel => (level === 'off' ? 'view' : level);

const useLevel = () =>
  useKept<RemoteLevel>(
    LEVEL,
    () => engineOf('this')?.remoteAccess() ?? Promise.reject(new Error('The engine isn’t reached.')),
    { lasting: true },
  );

const levelWords: Record<RemoteLevel, string> = {
  off: 'Your other devices can’t reach the agents here.',
  view: 'They see the agents here, their conversations, files and changes, and watch their terminals.',
  control:
    'They see the agents here, message, steer, stop and answer them, and change their files. They can type in a terminal, which runs any command here as you.',
  full: 'They do all you can with the agents here, and make, start, fork and end them. They can type in a terminal, which runs any command here as you.',
};
const levelSays = (level: RemoteLevel) => `${levelWords[level]} It holds for your computers that connect over SSH too.`;

function Connect({ here, joined }: { here: string; joined: (now: Tunnel) => void }) {
  const level = useLevel();
  const [code, setCode] = useState('');
  const [name, setName] = useState(here);
  const [picked, setPicked] = useState<RemoteLevel | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Error | null>(null);
  const was = level.value;
  const most = picked ?? (was ? startsAt(was) : 'view');
  const host = codeHost(code);
  const ready = !!code.trim() && !!name.trim() && !!was && !busy;
  const connect = async () => {
    const engine = engineOf('this');
    if (!ready || !engine || !was) return;
    const lowered = ranked.indexOf(most) < ranked.indexOf(was);
    setBusy(true);
    setRefused(null);
    try {
      if (lowered) await engine.setRemoteAccess(most);
      const now = await joinTunnel(codeIn(code), name.trim());
      const set =
        lowered || most === was
          ? true
          : await engine.setRemoteAccess(most).then(
              () => true,
              () => false,
            );
      if (set) level.change(most);
      else toast('It is connected, but what others may do here couldn’t be changed.', 8000);
      joined(now);
    } catch (error) {
      if (lowered) await engine.setRemoteAccess(was).catch(() => level.again());
      setRefused(error instanceof Error ? error : new Error(words(error)));
      setBusy(false);
    }
  };
  return (
    <>
      <p className="lede">
        Connect this computer to see and steer its agents from your iPhone or a browser, without opening a port. What
        they say is sealed between your devices: Murmello Cloud passes it on and can’t read it.
      </p>
      <ul className="list rows form">
        <li>
          <label className="k" htmlFor="cloud-code">
            Join code
          </label>
          <div className="grow cloud-code">
            <div className="field sm mono">
              <input
                id="cloud-code"
                type="text"
                spellCheck={false}
                autoComplete="off"
                placeholder="mmj1.…"
                value={code}
                disabled={busy}
                onChange={(event) => {
                  setCode(event.target.value);
                  setRefused(null);
                }}
              />
            </div>
            <small>
              {host
                ? `Connects to ${host}. Only use a code you made yourself or got from your organization.`
                : 'Add a computer in Murmello on your iPhone or in a browser, and paste the code or the whole command it shows.'}
            </small>
          </div>
        </li>
        <li>
          <label className="k" htmlFor="cloud-name">
            Name
          </label>
          <div className="field sm">
            <input
              id="cloud-name"
              type="text"
              maxLength={LONGEST_NAME}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </li>
        <Row name="Others may" title={remoteLevels.find((each) => each.id === most)?.name} detail={levelSays(most)}>
          <Picker
            label="The most your other devices may do here"
            value={most}
            options={remoteLevels.filter((each) => each.id !== 'off')}
            onPick={(id) => setPicked(id as RemoteLevel)}
            disabled={busy}
          />
        </Row>
        <li>
          <span className="k" />
          <span className="grow" />
          <Button kind="pri" small disabled={!ready} onClick={() => void connect()}>
            {busy ? 'Connecting…' : 'Connect'}
          </Button>
        </li>
      </ul>
      {refused ? (
        <>
          <p className="lede warn" role="alert">
            {refused.message}
          </p>
          {refused instanceof CloudProblem && refused.unreachable ? <CheckNetwork /> : null}
        </>
      ) : null}
    </>
  );
}

function Leave({ joined, close, left }: { joined: Joined; close: () => void; left: () => void }) {
  const [busy, setBusy] = useState(false);
  const leave = () => {
    setBusy(true);
    leaveTunnel().then(
      ({ told }) => {
        close();
        left();
        toast(
          told
            ? 'This computer left Murmello Cloud.'
            : 'This computer left, but Murmello Cloud couldn’t be told. Remove it there too.',
          told ? 2600 : 8000,
        );
      },
      (error: unknown) => {
        setBusy(false);
        toast(words(error), 6000);
      },
    );
  };
  return (
    <Ask
      title="Leave Murmello Cloud?"
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            Stay
          </Button>
          <Button kind="sec" className="danger" disabled={busy} onClick={leave}>
            {busy ? 'Leaving…' : 'Leave'}
          </Button>
        </>
      }
    >
      <p className="lede">{`Your other devices can’t reach ${joined.name} any more, and those connected now are cut off.`}</p>
      <p className="lede">Its agents go on here. To connect again, you need a new join code.</p>
    </Ask>
  );
}

function Membership({ joined, change }: { joined: Joined; change: (now: Tunnel) => void }) {
  const machine = useWorld((world) => world.machines.find((each) => each.kind === 'this'));
  const [busy, setBusy] = useState(false);
  const level = useLevel().value;
  const [leaving, setLeaving] = useState(false);
  const state = stateOf(joined);
  const held = joined.state === 'held';
  const gone = joined.state === 'removed' || joined.state === 'replaced';
  const hold = () => {
    setBusy(true);
    holdTunnel(!held)
      .then(change, (error: unknown) => toast(words(error), 6000))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <ul className="list rows form">
        <Row name="State" title={<State tone={state.tone}>{state.says}</State>} detail={problemWords(joined)}>
          {gone ? null : (
            <Button kind="sec" small disabled={busy} onClick={hold}>
              {held ? 'Connect again' : 'Hold the connection'}
            </Button>
          )}
        </Row>
        <Row name="Name" title={joined.name} detail={`On ${hostOf(joined.url)}`} />
        <Row
          name="Whose"
          title={joined.account ? <span className="mono">{joined.account}</span> : 'No person is known'}
          detail={
            joined.account
              ? 'The account whose device made the join code.'
              : 'Your sessions here don’t show on your other devices until this computer leaves and joins again with a new code. A computer that belongs to an organization has no person.'
          }
        />
        {machine ? (
          <Row
            name="Others may"
            title={remoteLevels.find((each) => each.id === level)?.name ?? 'Not known yet'}
            detail={level ? levelSays(level) : null}
          >
            <RemoteAccess machine={machine} />
          </Row>
        ) : null}
        <li>
          <span className="k" />
          <span className="grow" />
          <Button kind="sec" small className="danger" onClick={() => setLeaving(true)}>
            Leave…
          </Button>
        </li>
      </ul>
      {joined.state === 'connecting' && joined.problem ? <CheckNetwork /> : null}
      {leaving ? (
        <Leave joined={joined} close={() => setLeaving(false)} left={() => change({ joined: null, held: false })} />
      ) : null}
    </>
  );
}

function LimitsHere({ limits, change }: { limits: Limits; change: (now: Limits | null) => void }) {
  const { ceiling, organization, left, problem } = limits;
  const [busy, setBusy] = useState(false);
  const lift = () => {
    setBusy(true);
    liftLimits()
      .then(change, () => toast('They couldn’t be lifted. Try again in a moment.', 6000))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <h6>Limits on this computer</h6>
      <ul className="list rows form">
        <Row
          name="Set by"
          title={organization ?? 'This computer’s own file'}
          detail={
            left
              ? 'This computer left that organization. Its limits hold until you lift them or connect somewhere else.'
              : 'No approval here goes beyond these.'
          }
        >
          {left ? (
            <Button kind="sec" small disabled={busy} onClick={lift}>
              Lift them
            </Button>
          ) : null}
        </Row>
        {problem ? <Row name="Problem" title="The strictest limits hold for now" detail={problem} /> : null}
        {ceiling && ceiling.sandbox !== 'off' ? <Row name="Sandbox" title={sandboxLimit[ceiling.sandbox]} /> : null}
        {ceiling?.hosts ? (
          <Row
            name="Domains"
            title={ceiling.hosts.length ? 'Only these can be reached' : 'None can be reached'}
            detail={
              ceiling.hosts.length
                ? `${ceiling.hosts.join(', ')}, and what an agent’s own service needs`
                : 'Besides what an agent’s own service needs'
            }
          />
        ) : null}
        {ceiling && !ceiling.setup ? (
          <Row name="Setup" title="What a repository asks to run isn’t run, even if you approve it" />
        ) : null}
      </ul>
    </>
  );
}

export function CloudSettings() {
  const here = useWorld((world) => world.machines.find((each) => each.kind === 'this')?.name ?? '');
  const tunnel = useKept<Tunnel>('cloud-tunnel', readTunnel);
  const limits = useKept<Limits | null>('cloud-limits', readLimits);
  const [readTunnelAgain, readLimitsAgain] = [tunnel.again, limits.again];
  useEffect(() => {
    const look = () => {
      void readTunnelAgain();
      void readLimitsAgain();
    };
    const often = window.setInterval(() => document.visibilityState === 'visible' && look(), LOOKS_AGAIN);
    return () => window.clearInterval(often);
  }, [readTunnelAgain, readLimitsAgain]);
  const now = tunnel.value;
  return (
    <div className="cloud">
      {now ? (
        now.joined ? (
          <Membership joined={now.joined} change={tunnel.change} />
        ) : (
          <Connect here={here} joined={tunnel.change} />
        )
      ) : (
        <p className="lede">{tunnel.problem ?? 'Reading…'}</p>
      )}
      {limits.value ? <LimitsHere limits={limits.value} change={limits.change} /> : null}
    </div>
  );
}
