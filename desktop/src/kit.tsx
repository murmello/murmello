import { type ButtonHTMLAttributes, type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import { useStore } from './model/store.ts';
import type { AgentStatus, FaceTint } from './model/types.ts';
import { ui } from './model/ui.ts';

/** The small parts every screen is made of. Their look is `design/kit.css`; these only say which part is which. */

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

export function Icon({ name, size, className }: { name: string; size?: 'sm' | 'lg'; className?: string }) {
  return <i className={cx('ic', `i-${name}`, size, className)} aria-hidden="true" />;
}

/** The mark at work, the app's own mark moving: its three heads, each lifted 62 in turn (back, middle, front, 0.18 s
 *  apart) on a 1.4 s beat and still for its last 45%; the front one blinks once it has landed. A head behind is cut by
 *  the one in front grown by the gap, and the cut moves with that head, so the gap between two never closes. Each mark
 *  starts its heads where the clock's beat is, so every mark on screen moves in step; still under Reduce Motion
 *  (`design/kit.css`). The heads are the icon's (`scripts/draw-icon.mjs`) with plain arcs for corners, a wider gap and
 *  larger eyes, as the icon's smallest sizes have: at 14 to 16 wide nothing finer shows. */
type Head = { cx: number; cy: number; a: number; delay: number };
const back: Head = { cx: 336, cy: 688, a: 173, delay: 0 };
const mid: Head = { cx: 444, cy: 580, a: 215, delay: 0.18 };
const front: Head = { cx: 596, cy: 428, a: 262, delay: 0.36 };
/** The gap between two heads, a corner's radius in parts of its head's half-size, and how far a head is lifted. */
const GAP = 46,
  CORNER = 0.52,
  LIFT = 62;
/** The square the resting mark fills, and a rectangle wider than anything the mark draws, for a mask to start from. */
const BOX = { x: 154.5, y: 157.5, side: 712 };
const ALL = { x: 0, y: -200, width: 1024, height: 1424 };
const tenth = (value: number) => Math.round(value * 10) / 10;
/** A head as a path: a square of half-size `a` about (cx, cy) with round corners; `more` grows it, corners and all. */
function headPath({ cx, cy, a }: Head, more = 0): string {
  const half = a + more;
  const r = tenth(a * CORNER + more);
  const side = tenth(2 * (half - r));
  return `M${tenth(cx - half + r)} ${cy - half}h${side}a${r} ${r} 0 0 1 ${r} ${r}v${side}a${r} ${r} 0 0 1 ${-r} ${r}h${-side}a${r} ${r} 0 0 1 ${-r} ${-r}v${-side}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}
/** The front head's eyes, two pills. In parts of the head's half-size: an eye's width and height, how far it is from
 *  the middle, how far below it. */
const EYE = { w: 0.295, h: 0.543, apart: 0.28, below: 0.08 };
const eyes = [-1, 1].map((side) => ({
  x: tenth(front.cx + side * EYE.apart * front.a - (EYE.w * front.a) / 2),
  y: tenth(front.cy + EYE.below * front.a - (EYE.h * front.a) / 2),
  width: tenth(EYE.w * front.a),
  height: tenth(EYE.h * front.a),
  rx: tenth((EYE.w * front.a) / 2),
}));
const BEAT = 1.4;

/** `size` wide and as tall at rest; it draws a lift's height more above, so a lifted head is never cut off. */
export function WorkingMark({ size = 16 }: { size?: number }) {
  // The masks' ids, which `url(#…)` names: only the characters an id may have there.
  const id = `wm${useId().replace(/[^\w-]/g, '')}`;
  const into = useRef((Date.now() / 1000) % BEAT).current;
  const starts = (head: Head) => ({ animationDelay: `${(head.delay - into).toFixed(3)}s` });
  return (
    <svg
      className="wm"
      width={size}
      height={(size * (BOX.side + LIFT)) / BOX.side}
      viewBox={`${BOX.x} ${BOX.y - LIFT} ${BOX.side} ${BOX.side + LIFT}`}
      style={{ marginTop: (-size * LIFT) / BOX.side }}
      aria-hidden="true"
    >
      <defs>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" {...ALL}>
          <rect {...ALL} fill="#fff" />
          <path className="head" style={starts(mid)} d={headPath(mid, GAP)} fill="#000" />
        </mask>
        <mask id={`${id}f`} maskUnits="userSpaceOnUse" {...ALL}>
          <rect {...ALL} fill="#fff" />
          <path className="head" style={starts(front)} d={headPath(front, GAP)} fill="#000" />
        </mask>
        <mask id={`${id}e`} maskUnits="userSpaceOnUse" {...ALL}>
          <rect {...ALL} fill="#fff" />
          {eyes.map((eye) => (
            <rect key={eye.x} className="eye" style={starts(front)} {...eye} fill="#000" />
          ))}
        </mask>
      </defs>
      <g mask={`url(#${id}m)`}>
        <path className="head back" style={starts(back)} d={headPath(back)} />
      </g>
      <g mask={`url(#${id}f)`}>
        <path className="head mid" style={starts(mid)} d={headPath(mid)} />
      </g>
      <g className="head" style={starts(front)}>
        <path className="front" mask={`url(#${id}e)`} d={headPath(front)} />
      </g>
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
