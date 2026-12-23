import {
  type CSSProperties,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, cx, Empty, Icon, IconButton, Light, Switch, type Tone } from '../kit.tsx';
import { timeOfDay } from '../lib/time.ts';
import {
  type ComputerAct,
  type ComputerAnswer,
  type ComputerLive,
  type ComputerStep,
  type ComputerWindow,
  groupSteps,
  KEPT_STEPS,
  type StepRow,
  stepWords,
} from '../model/computer.ts';
import { complain, lacks, useComputerAccess } from '../model/computer-access.ts';
import type { Agent } from '../model/types.ts';
import { useSource } from '../world.tsx';
import { ComputerPermissions } from './ComputerPermissions.tsx';

const NEAR_THE_END = 40;
const PRESS_LASTS = 520;

interface Stage {
  canvas: HTMLCanvasElement | null;
  hand: HTMLElement | null;
  ring: HTMLElement | null;
  picture: ImageBitmap | null;
  at: { x: number; y: number } | null;
  size: { width: number; height: number } | null;
  asked: number;
  drawn: number;
}

const freshStage = (): Stage => ({
  canvas: null,
  hand: null,
  ring: null,
  picture: null,
  at: null,
  size: null,
  asked: 0,
  drawn: 0,
});

function paint({ canvas, picture }: Stage): void {
  if (!canvas || !picture) return;
  if (canvas.width !== picture.width) canvas.width = picture.width;
  if (canvas.height !== picture.height) canvas.height = picture.height;
  canvas.getContext('2d')?.drawImage(picture, 0, 0);
}

function place({ hand, at, size }: Stage): void {
  if (!hand || !at || !size) return;
  const across = (at.x / size.width) * 100;
  hand.style.setProperty('--x', String(across));
  hand.style.setProperty('--y', String((at.y / size.height) * 100));
  hand.classList.toggle('flip', across > 72);
}

function pressAt({ ring }: Stage): void {
  if (!ring || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ring.animate(
    [
      { opacity: 0.9, transform: 'translate(-50%, -50%) scale(0.25)' },
      { opacity: 0, transform: 'translate(-50%, -50%) scale(1)' },
    ],
    { duration: PRESS_LASTS, delay: 90, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
  );
}

function useLive(agent: string, showing: boolean) {
  const source = useSource().computer;
  const [live, setLive] = useState<ComputerLive | null>(null);
  const [steps, setSteps] = useState<ComputerStep[]>([]);
  const [lost, setLost] = useState(false);
  const [pictured, setPictured] = useState(false);
  const [pointing, setPointing] = useState(false);
  const stage = useRef<Stage>(freshStage());

  useEffect(() => {
    if (!showing) return;
    const held = stage.current;
    let over = false;
    const stop = source.watch(agent, {
      live(now) {
        setLost(false);
        setLive(now);
        held.size = now.window;
        if (now.pointer) held.at = now.pointer;
        setPointing(now.pointer !== null);
        if (!now.window) setPictured(false);
        place(held);
      },
      steps(more, first) {
        setSteps((was) => (first ? more : [...was, ...more]).slice(-KEPT_STEPS));
      },
      pointer(x, y, press) {
        held.at = { x, y };
        setPointing(true);
        place(held);
        if (press) pressAt(held);
      },
      picture(jpeg) {
        held.asked += 1;
        const mine = held.asked;
        void createImageBitmap(jpeg).then(
          (picture) => {
            if (over || mine < held.drawn) {
              picture.close();
              return;
            }
            held.drawn = mine;
            held.picture?.close();
            held.picture = picture;
            paint(held);
            setPictured(true);
          },
          () => {},
        );
      },
      lost() {
        setLost(true);
      },
    });
    return () => {
      over = true;
      stop();
    };
  }, [source, agent, showing]);

  useEffect(() => {
    const held = stage.current;
    return () => {
      held.picture?.close();
      held.picture = null;
    };
  }, []);

  return { live, steps, lost, pictured, pointing, stage };
}

export function ComputerPane({ agent, showing }: { agent: Agent; showing: boolean }) {
  const source = useSource().computer;
  const { live, steps, lost, pictured, pointing, stage } = useLive(agent.id, showing);
  const access = useComputerAccess(agent.machine, showing);
  const { again } = access;
  const [taken, setTaken] = useState(false);
  const [sending, setSending] = useState(false);
  const state = live?.state ?? null;
  const on = live?.on;
  const linked = live?.linked;

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when either changes
  useEffect(() => {
    if (showing) void again();
  }, [again, showing, on, linked]);
  useEffect(() => {
    if (state !== 'paused') setTaken(false);
  }, [state]);

  const send = async (...acts: ComputerAct[]) => {
    setSending(true);
    try {
      for (const act of acts) await source.act(agent.id, act);
    } catch (error) {
      complain(error);
    } finally {
      setSending(false);
    }
  };
  const answer = (id: number, given: ComputerAnswer) => {
    setSending(true);
    void source
      .answer(agent.id, id, given)
      .catch(complain)
      .finally(() => setSending(false));
  };
  const allowAgent = (next: boolean) => void source.allowAgent(agent.id, next).catch(complain);

  if (!live)
    return (
      <Pane>
        {lost ? (
          <Empty icon="cursor" title="Not reached">
            Murmello’s engine isn’t answering. This shows again once it does.
          </Empty>
        ) : (
          <p className="cu-quiet">Reading…</p>
        )}
      </Pane>
    );

  if (!live.available)
    return (
      <Pane>
        <Empty icon="cursor" title="Not on this computer">
          Computer use takes a Mac, with a Murmello that has it. The one this agent runs on doesn’t.
        </Empty>
      </Pane>
    );

  if (!live.on)
    return (
      <Pane>
        <Empty
          icon="cursor"
          title="Computer use is off"
          actions={[
            {
              words: 'Turn it on',
              kind: 'pri',
              run: () => void source.allow(agent.machine, true).then(access.change).catch(complain),
            },
          ]}
        >
          Turn it on and your agents can work in this Mac’s apps in the background, while you keep using it. You see it
          all here, and each app is asked about first.
        </Empty>
      </Pane>
    );

  if (!live.allowed)
    return (
      <Pane>
        <Empty
          icon="cursor"
          title={`${agent.name} is kept out of your apps`}
          actions={[{ words: 'Let it use apps', kind: 'pri', run: () => allowAgent(true) }]}
        >
          Your other agents may still use them.
        </Empty>
      </Pane>
    );

  const able = access.value?.agents.find((each) => each.id === agent.id)?.able !== false;
  const missing = lacks(access.value);
  const started = live.window !== null || live.asking !== null || steps.length > 0;

  if (missing.includes('accessibility') && access.value)
    return (
      <Pane>
        <div className="cu-ask-mac">
          <h3>macOS has to allow it first</h3>
          <p>Allow both for Murmello in System Settings, then come back here.</p>
          <ComputerPermissions access={access.value} machine={agent.machine} changed={access.change} />
        </div>
      </Pane>
    );

  if (!started)
    return (
      <Pane>
        {!able ? (
          <Empty icon="cursor" title="Its program can’t take this yet">
            Murmello can’t hand computer use to the program this agent runs.
          </Empty>
        ) : !live.linked ? (
          <Empty icon="cursor" title="Ready when it starts again">
            An agent gets this as it starts, and this one hasn’t since it was turned on.
          </Empty>
        ) : (
          <Empty icon="cursor" title="Nothing yet">
            Ask {agent.name} to do something in one of your apps. Its window, its pointer and every step show here,
            while you keep working.
          </Empty>
        )}
      </Pane>
    );

  const going = state === 'working' || (state === 'resting' && agent.status === 'working');
  const app = live.asking?.app ?? live.window?.app ?? steps.at(-1)?.app ?? '';

  return (
    <Pane>
      <div className="tbar cu-bar">
        <Status state={state} app={app} lost={lost} />
        {live.window?.title && live.window.title !== app ? <small className="clip">{live.window.title}</small> : null}
        <span className="grow" />
        {live.window ? (
          <IconButton icon="open" label={`Bring ${live.window.app} to the front`} onClick={() => void send('show')} />
        ) : null}
        <span className="cu-may" data-tip="Whether this agent may use your apps">
          <Switch label={`Let ${agent.name} use apps`} on={live.allowed} onChange={allowAgent} />
        </span>
      </div>
      <div className="cu-body">
        <div className={cx('cu-stage', `now-${going ? 'working' : (state ?? 'resting')}`, lost && 'lost')}>
          <div className="cu-room">
            {live.window ? (
              <Window name={agent.name} window={live.window} stage={stage} pointing={pointing}>
                {pictured ? null : (
                  <span className="cu-blank">
                    {missing.includes('screen') ? 'No picture: macOS doesn’t allow Screen Recording yet.' : null}
                  </span>
                )}
              </Window>
            ) : null}
            {live.asking ? (
              <Question
                key={live.asking.id}
                name={agent.name}
                app={live.asking.app}
                disabled={sending}
                answer={(given) => answer(live.asking?.id ?? 0, given)}
              />
            ) : live.window ? null : (
              <p className="cu-quiet">No window open right now.</p>
            )}
          </div>
          {live.asking ? null : going ? (
            <div className="cu-dock" role="group" aria-label="What it does">
              <Button kind="quiet" small icon="pause" disabled={sending} onClick={() => void send('pause')}>
                Pause
              </Button>
              <Button
                kind="quiet"
                small
                icon="cursor"
                disabled={sending || !live.window}
                onClick={() => {
                  setTaken(true);
                  void send('pause', 'show');
                }}
              >
                Take over
              </Button>
              <StopButton disabled={sending} stop={() => void send('stop')} />
            </div>
          ) : state === 'paused' ? (
            <div className="cu-dock" role="group" aria-label="What it does">
              <Button kind="pri" small icon="play" disabled={sending} onClick={() => void send('resume')}>
                {taken ? 'Give it back' : 'Resume'}
              </Button>
              <StopButton disabled={sending} stop={() => void send('stop')} />
            </div>
          ) : state === 'stopped' ? (
            <div className="cu-dock" role="group" aria-label="What it does">
              <span>Stopped until you tell it more</span>
              <Button kind="sec" small disabled={sending} onClick={() => void send('continue')}>
                Let it continue
              </Button>
            </div>
          ) : null}
        </div>
        <Steps steps={steps} going={state === 'working'} />
      </div>
    </Pane>
  );
}

function Pane({ children }: { children: ReactNode }) {
  return (
    <div className="pane p-computer" role="tabpanel" aria-label="Computer use">
      {children}
    </div>
  );
}

function StopButton({ disabled, stop }: { disabled: boolean; stop: () => void }) {
  return (
    <button type="button" className="btn sm cu-stop" disabled={disabled} onClick={stop}>
      <i aria-hidden="true" />
      Stop
    </button>
  );
}

function Status({ state, app, lost }: { state: ComputerLive['state']; app: string; lost: boolean }) {
  const said: Record<NonNullable<ComputerLive['state']>, [Tone, string]> = {
    working: ['you', 'Working in'],
    asking: ['you', 'Asks to use'],
    paused: ['off', 'Paused in'],
    stopped: ['off', 'Stopped in'],
    resting: ['idle', 'Last in'],
  };
  const [tone, says] = lost ? (['off', 'Reconnecting to'] as const) : said[state ?? 'resting'];
  return (
    <span className={cx('cu-status', state === 'working' && !lost && 'live')} role="status">
      <Light tone={tone} />
      <span>{says}</span>
      <b className="clip">{app || 'your apps'}</b>
    </span>
  );
}

function Window({
  name,
  window: shown,
  stage,
  pointing,
  children,
}: {
  name: string;
  window: ComputerWindow;
  stage: { current: Stage };
  pointing: boolean;
  children: ReactNode;
}) {
  const canvas = useCallback(
    (node: HTMLCanvasElement | null) => {
      stage.current.canvas = node;
      paint(stage.current);
    },
    [stage],
  );
  const hand = useCallback(
    (node: HTMLSpanElement | null) => {
      stage.current.hand = node;
      stage.current.ring = node?.querySelector<HTMLElement>('.cu-ring') ?? null;
      place(stage.current);
    },
    [stage],
  );
  const { width, height, radius } = shown;
  const look = {
    '--w': width,
    '--h': height,
    '--round': `${(radius / width) * 100}% / ${(radius / height) * 100}%`,
  } as CSSProperties;
  return (
    <div className="cu-window" style={look} role="img" aria-label={`${shown.app}, as ${name} sees it`}>
      <div className="cu-screen">
        <canvas ref={canvas} />
        {children}
        <span className="cu-edge" />
      </div>
      {pointing ? (
        <span className="cu-hand" ref={hand} aria-hidden="true">
          <i className="cu-ring" />
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M4.2 5.6 9.4 19.7c.5 1.3 2.3 1.3 2.7 0l1.8-4.9c.2-.4.5-.8.9-.9l4.9-1.8c1.3-.5 1.3-2.3 0-2.7L5.6 4.2c-.9-.3-1.8.5-1.4 1.4Z" />
          </svg>
          <b>{name}</b>
        </span>
      ) : null}
    </div>
  );
}

function Question({
  name,
  app,
  disabled,
  answer,
}: {
  name: string;
  app: string;
  disabled: boolean;
  answer: (given: ComputerAnswer) => void;
}) {
  return (
    <section className="cu-question" aria-label={`Let ${name} use ${app}?`}>
      <span className="tile">
        <Icon name="cursor" size="lg" />
      </span>
      <h3>
        Let {name} use {app}?
      </h3>
      <p>It can read its windows and press and type in them, in the background. You can stop it at any time.</p>
      <div className="cu-answers">
        <Button kind="pri" disabled={disabled} onClick={() => answer('always')}>
          Always allow
        </Button>
        <Button kind="sec" disabled={disabled} onClick={() => answer('hour')}>
          For an hour
        </Button>
        <Button kind="quiet" disabled={disabled} onClick={() => answer('no')}>
          Don’t allow
        </Button>
      </div>
    </section>
  );
}

function Steps({ steps, going }: { steps: ComputerStep[]; going: boolean }) {
  const groups = useMemo(() => groupSteps(steps), [steps]);
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const newest = steps.at(-1)?.n;
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the newest step
  useLayoutEffect(() => {
    const node = list.current;
    if (node && following.current) node.scrollTop = node.scrollHeight;
  }, [newest]);
  return (
    <section className="cu-steps" aria-label="Its steps">
      <header>
        <h6>Steps</h6>
        <small>{steps.length || ''}</small>
      </header>
      <div
        className="scroll"
        ref={list}
        onScroll={({ currentTarget: node }) => {
          following.current = node.scrollHeight - node.scrollTop - node.clientHeight < NEAR_THE_END;
        }}
      >
        {steps.length ? null : <p className="cu-quiet">Each thing it does is listed here.</p>}
        {groups.map((group) => (
          <div className="cu-group" key={group.rows[0]?.step.n}>
            {group.app ? <h6>{group.app}</h6> : null}
            <ol>
              {group.rows.map((row, place) => (
                <Step
                  key={row.step.n}
                  step={row.step}
                  times={row.times}
                  dated={minute(group.rows[place - 1]?.step) !== minute(row.step)}
                  now={going && row.step.n + row.times - 1 === newest}
                />
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

const minute = (step: ComputerStep | undefined) => (step ? Math.floor(step.at / 60_000) : null);

const Step = memo(function Step({ step, times, dated, now }: StepRow & { dated: boolean; now: boolean }) {
  const { icon, says, first, joint, second } = stepWords(step);
  return (
    <li className={cx(now && 'now', `is-${step.kind}`)}>
      <Icon name={icon} size="sm" />
      <span className="grow">
        {says}
        {first ? (
          <>
            {' '}
            <b>{first}</b>
          </>
        ) : null}
        {joint && second ? (
          <>
            {` ${joint} `}
            <b>{second}</b>
          </>
        ) : null}
      </span>
      {times > 1 ? <em>×{times}</em> : null}
      {dated ? <time>{timeOfDay(step.at)}</time> : null}
    </li>
  );
});
