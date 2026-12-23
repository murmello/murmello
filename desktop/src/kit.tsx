import { type ButtonHTMLAttributes, type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import { useStore } from './model/store.ts';
import type { AgentStatus, FaceTint } from './model/types.ts';
import { ui } from './model/ui.ts';

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

export function Icon({ name, size, className }: { name: string; size?: 'sm' | 'lg'; className?: string }) {
  return <i className={cx('ic', `i-${name}`, size, className)} aria-hidden="true" />;
}

type Head = { cx: number; cy: number; a: number; delay: number };
const back: Head = { cx: 336, cy: 688, a: 173, delay: 0 };
const mid: Head = { cx: 444, cy: 580, a: 215, delay: 0.18 };
const front: Head = { cx: 596, cy: 428, a: 262, delay: 0.36 };
const GAP = 46,
  CORNER = 0.52,
  LIFT = 62;
const BOX = { x: 154.5, y: 157.5, side: 712 };
const ALL = { x: 0, y: -200, width: 1024, height: 1424 };
const tenth = (value: number) => Math.round(value * 10) / 10;
function headPath({ cx, cy, a }: Head, more = 0): string {
  const half = a + more;
  const r = tenth(a * CORNER + more);
  const side = tenth(2 * (half - r));
  return `M${tenth(cx - half + r)} ${cy - half}h${side}a${r} ${r} 0 0 1 ${r} ${r}v${side}a${r} ${r} 0 0 1 ${-r} ${r}h${-side}a${r} ${r} 0 0 1 ${-r} ${-r}v${-side}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}
const EYE = { w: 0.295, h: 0.543, apart: 0.28, below: 0.08 };
const eyes = [-1, 1].map((side) => ({
  x: tenth(front.cx + side * EYE.apart * front.a - (EYE.w * front.a) / 2),
  y: tenth(front.cy + EYE.below * front.a - (EYE.h * front.a) / 2),
  width: tenth(EYE.w * front.a),
  height: tenth(EYE.h * front.a),
  rx: tenth((EYE.w * front.a) / 2),
}));
const BEAT = 1.4;

export function WorkingMark({ size = 16 }: { size?: number }) {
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

export type Tone = 'you' | 'done' | 'working' | 'idle' | 'off';
export const toneClass = (tone: Tone) => `is-${tone}`;

export function Light({ tone, says, className }: { tone: Tone; says?: string; className?: string }) {
  return says ? (
    <i className={cx('st', toneClass(tone), className)} role="img" aria-label={says} />
  ) : (
    <i className={cx('st', toneClass(tone), className)} aria-hidden="true" />
  );
}

export function State({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cx('state', toneClass(tone))}>
      <Light tone={tone} />
      {children}
    </span>
  );
}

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

export const shownStatus = (status: AgentStatus, unseen: boolean): ShownStatus =>
  status === 'idle' && unseen ? 'done' : status;
const useShown = (status: AgentStatus, agent: string | undefined) =>
  shownStatus(
    status,
    useStore(ui, (state) => agent !== undefined && state.unseen.includes(agent)),
  );

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>;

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

export function Switch({
  label,
  on,
  disabled,
  onChange,
}: {
  label: string;
  on: boolean;
  disabled?: boolean | undefined;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className={cx('switch', on && 'on')}
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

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

export function Keys({ keys }: { keys: string }) {
  return <kbd className="keys">{keys}</kbd>;
}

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

export interface EmptyAction {
  words: string;
  run: () => void;
  icon?: string;
  kind?: 'pri' | 'sec' | 'quiet';
}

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
