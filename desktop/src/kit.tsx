import { type ButtonHTMLAttributes, type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import { useStore } from './model/store.ts';
import type { AgentStatus, FaceTint } from './model/types.ts';
import { ui } from './model/ui.ts';

/** The small parts every screen is made of. Their look is `design/kit.css`; these only say which part is which. */

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

export function Icon({ name, size, className }: { name: string; size?: 'sm' | 'lg'; className?: string }) {
  return <i className={cx('ic', `i-${name}`, size, className)} aria-hidden="true" />;
}

/** The pods mark at work, every app's (the Mac's KitWorkingMark, the phone's PodsMark, the web's WorkingMark): four
 *  isometric pods, the orange one at the back, each lifted 11.6 in turn (back, left, front, right, 0.18 s apart) on a
 *  1.4 s beat and still for its last 45%. Each mark starts its pods where the clock's beat is, so every mark on screen
 *  moves in step; still under Reduce Motion (`design/kit.css`). */
const pods = [
  { x: 0, y: -44.8, h: 24.8, delay: 0 },
  { x: -34.6, y: 20, h: 20, delay: 0.18 },
  { x: 34.6, y: 20, h: 20, delay: 0.54 },
  { x: 0, y: 40, h: 20, delay: 0.36 },
];
/** A pod's top half-width and half-height. */
const half = 27,
  rise = 15.6;
/** A pod's faces, left, right, then top, with its top diamond's centre at (x, y) and its sides `h` tall. */
const podFaces = ({ x, y, h }: { x: number; y: number; h: number }) => [
  `${x - half},${y} ${x},${y + rise} ${x},${y + rise + h} ${x - half},${y + h}`,
  `${x + half},${y} ${x},${y + rise} ${x},${y + rise + h} ${x + half},${y + h}`,
  `${x},${y - rise} ${x + half},${y} ${x},${y + rise} ${x - half},${y}`,
];
/** The orange pod's shading, each face a two-stop gradient where it stands: its sides top to bottom, its top corner to corner. */
const hot = pods[0]!;
const hotShades: [from: string, to: string, x1: number, y1: number, x2: number, y2: number][] = [
  ['#FF8A4D', '#FF6A45', hot.x - half, hot.y, hot.x - half, hot.y + rise + hot.h],
  ['#EA5E7A', '#D84A6E', hot.x + half, hot.y, hot.x + half, hot.y + rise + hot.h],
  ['#FFD27A', '#FFB45E', hot.x - half, hot.y - rise, hot.x + half, hot.y + rise],
];
const BEAT = 1.4;

/** `size` wide. It is laid out 137 units tall and draws 13 more above, so a lifted pod is never cut off. */
export function WorkingMark({ size = 16 }: { size?: number }) {
  // The gradients' ids, which `url(#…)` names: only the characters an id may have there.
  const id = `wm${useId().replace(/[^\w-]/g, '')}`;
  const into = useRef((Date.now() / 1000) % BEAT).current;
  return (
    <svg
      className="wm"
      width={size}
      height={(size * 150) / 124}
      viewBox="-62 -74 124 150"
      style={{ marginTop: (-size * 13) / 124 }}
      aria-hidden="true"
    >
      <defs>
        {hotShades.map(([from, to, x1, y1, x2, y2], side) => (
          <linearGradient
            // biome-ignore lint/suspicious/noArrayIndexKey: two fixed shades, one per side, never reordered
            key={side}
            id={`${id}${side}`}
            gradientUnits="userSpaceOnUse"
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
          >
            <stop offset="0" stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        ))}
      </defs>
      {pods.map((pod, index) => (
        <g
          // biome-ignore lint/suspicious/noArrayIndexKey: the pods are fixed geometry, never reordered
          key={index}
          className="pod"
          style={{ animationDelay: `${(pod.delay - into).toFixed(3)}s` }}
        >
          {podFaces(pod).map((points, side) => (
            <polygon
              // biome-ignore lint/suspicious/noArrayIndexKey: a pod's faces are fixed geometry, never reordered
              key={side}
              points={points}
              {...(index === 0 ? { fill: `url(#${id}${side})` } : { className: `sand${side}` })}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** An agent's face, which says its state, so no light is drawn beside it: it takes the state's colour (a face with no
 *  state keeps its agent's tint), and its eyes say it too. At work they are open, blink and look about; needing the
 *  person they are open and the face swells softly; done while the person was elsewhere they are open; idle they are
 *  closed and rise and fall slowly, asleep. One that ended (`asleep`) has them closed and still. Given the agent, an
 *  idle one it finished unseen shows as done. */
export function Face({
  tint,
  size,
  status,
  agent,
  asleep,
}: {
  tint: FaceTint;
  size?: 'xs' | 'lg';
  status?: AgentStatus;
  agent?: string;
  asleep?: boolean;
}) {
  const shown = useShown(status ?? 'idle', agent);
  const state = asleep || !status ? null : shown;
  const className = cx(
    'face',
    tint > 1 && `f${tint}`,
    size,
    (asleep || state === 'idle') && 'zz',
    state === 'idle' && 'dozing',
    state === 'working' && 'busy',
    state === 'needs-you' && 'you',
    state === 'done' && 'done',
  );
  return state ? (
    <b className={className} role="img" aria-label={statusWords[state]} />
  ) : (
    <b className={className} aria-hidden="true" />
  );
}

/** What a light says, the same five everywhere in the app: you are needed (`you`), done while you were elsewhere
 *  (`done`), at work right now (`working`), idle or on and well (`idle`), and offline or not connected (`off`). */
export type Tone = 'you' | 'done' | 'working' | 'idle' | 'off';
/** The class that gives a light, or the words of a state (`.state`), its tone. */
export const toneClass = (tone: Tone) => `is-${tone}`;

/** A light: a dot in one of the six tones. With `says` it is read out as those words; without, the words beside it
 *  say what it does. */
export function Light({ tone, says, className }: { tone: Tone; says?: string; className?: string }) {
  return says ? (
    <i className={cx('st', toneClass(tone), className)} role="img" aria-label={says} />
  ) : (
    <i className={cx('st', toneClass(tone), className)} aria-hidden="true" />
  );
}

/** A state in words with its light before them, both in its tone. */
export function State({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cx('state', toneClass(tone))}>
      <Light tone={tone} />
      {children}
    </span>
  );
}

/** An agent's state as it is shown: its status, and `done` while it is idle after a turn the person hasn't seen. */
export type ShownStatus = AgentStatus | 'done';
export const statusWords: Record<ShownStatus, string> = {
  'needs-you': 'Needs you',
  working: 'Working',
  done: 'Done',
  idle: 'Idle',
};
export const statusTones: Record<ShownStatus, Tone> = {
  'needs-you': 'you',
  working: 'working',
  done: 'done',
  idle: 'idle',
};

/** An agent's state as shown: an idle one that finished while the person was elsewhere is `done` until it is opened. */
export const shownStatus = (status: AgentStatus, unseen: boolean): ShownStatus =>
  status === 'idle' && unseen ? 'done' : status;
const useShown = (status: AgentStatus, agent: string | undefined) =>
  shownStatus(
    status,
    useStore(ui, (state) => agent !== undefined && state.unseen.includes(agent)),
  );

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>;

/** A square button that is only a glyph. Its name is read out, and shown when the pointer rests on it. */
export function IconButton({
  icon,
  label,
  keys,
  on,
  small,
  className,
  ...rest
}: ButtonProps & { icon: string; label: string; keys?: string; on?: boolean; small?: boolean }) {
  return (
    <button
      type="button"
      className={cx('ib', small && 'sm', on && 'on', className)}
      aria-label={label}
      data-tip={label}
      data-keys={keys}
      {...rest}
    >
      <Icon name={icon} {...(small ? { size: 'sm' as const } : {})} />
    </button>
  );
}

/** A tool in a tab's top row or one of its bars: glyph and name while the island is wide, glyph only when narrow.
 *  `keep` keeps the name at any width, for a tool that has no glyph or whose name is what it shows. */
export function Tool({
  icon,
  label,
  children,
  keep,
  on,
  className,
  ...rest
}: ButtonProps & { icon?: string; label: string; children?: ReactNode; keep?: boolean; on?: boolean }) {
  return (
    <button
      type="button"
      className={cx('tb', keep && 'keep', on && 'on', className)}
      aria-label={label}
      {...(keep ? {} : { 'data-tip': label })}
      {...rest}
    >
      {icon ? <Icon name={icon} size="sm" /> : null}
      {keep ? (children ?? label) : <span className="lbl">{children ?? label}</span>}
    </button>
  );
}

/** A shortcut as a key cap. In a sidebar row it shows while the pointer is on the row; on a button, always. */
export function Keys({ keys }: { keys: string }) {
  return <kbd className="keys">{keys}</kbd>;
}

/** A button with words. `keys` is its shortcut, shown on it: for the actions a person takes often from the keyboard. */
export function Button({
  kind,
  small,
  icon,
  keys,
  children,
  className,
  ...rest
}: ButtonProps & { kind: 'pri' | 'sec' | 'quiet'; small?: boolean | undefined; icon?: string; keys?: string }) {
  return (
    <button
      type="button"
      className={cx('btn', kind, small && 'sm', className)}
      {...(keys ? { 'aria-keyshortcuts': keys } : {})}
      {...rest}
    >
      {icon ? <Icon name={icon} size="sm" /> : null}
      {children}
      {keys ? <Keys keys={keys} /> : null}
    </button>
  );
}

/** Something to do about an empty place, as a button under its words: the first one usually `sec`, or `pri` where it
 *  is what the place is for. */
export interface EmptyAction {
  words: string;
  run: () => void;
  icon?: string;
  kind?: 'pri' | 'sec' | 'quiet';
}

/** A quiet message where a tab or a list has nothing to show: nothing there yet, or why it couldn't be read, with
 *  what can be done about it (`actions`) under the words. */
export function Empty({
  icon,
  title,
  children,
  actions,
}: {
  icon: string;
  title: string;
  children?: ReactNode;
  actions?: EmptyAction[];
}) {
  return (
    <div className="empty">
      <span className="tile">
        <Icon name={icon} size="lg" />
      </span>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {actions?.length ? (
        <div className="empty-acts">
          {actions.map((action) => (
            <Button
              key={action.words}
              kind={action.kind ?? 'sec'}
              small
              {...(action.icon ? { icon: action.icon } : {})}
              onClick={action.run}
            >
              {action.words}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Calls `away` when the person presses outside `inside` or presses Escape: how a menu knows to close. */
export function useDismiss(inside: RefObject<HTMLElement | null>, open: boolean, away: () => void): void {
  const latest = useRef(away);
  latest.current = away;
  useEffect(() => {
    if (!open) return;
    const pressed = (event: PointerEvent) => {
      if (event.target instanceof Node && !inside.current?.contains(event.target)) latest.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        latest.current();
      }
    };
    document.addEventListener('pointerdown', pressed, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', pressed, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [inside, open]);
}
