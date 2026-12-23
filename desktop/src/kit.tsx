import { type ButtonHTMLAttributes, type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { useStore } from './model/store.ts';
import type { AgentStatus } from './model/types.ts';
import { ui } from './model/ui.ts';

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

export function Icon({ name, size, className }: { name: string; size?: 'sm' | 'lg'; className?: string }) {
  return <i className={cx('ic', `i-${name}`, size, className)} aria-hidden="true" />;
}

const BEAT = 1.4;
const bars = [0, 1, 2].map((at) => {
  const x = at * 5;
  return { x, d: at ? `M${x} 0a4 4 0 0 1 4 4v8h-4Z` : 'M0 0h4v12h-4Z' };
});

function Bars({ state }: { state: ShownStatus }) {
  const into = useRef((Date.now() / 1000) % BEAT).current;
  return bars.map(({ x, d }, at) => (
    <path
      key={x}
      d={d}
      style={state === 'working' ? { animationDelay: `${(at * 0.2 - into - BEAT).toFixed(3)}s` } : undefined}
    />
  ));
}

export function WorkingMark({ size = 16 }: { size?: number }) {
  return (
    <svg className="mark is-working" width={size} height={size} viewBox="0 -1 14 14" aria-hidden="true">
      <Bars state="working" />
    </svg>
  );
}

export function AgentMark({
  size,
  status,
  agent,
  asleep,
}: {
  size?: 'xs' | 'lg';
  status?: AgentStatus | undefined;
  agent?: string;
  asleep?: boolean;
}) {
  const shown = useShown(status ?? 'idle', agent);
  const says = !asleep && status !== undefined;
  const state = says ? shown : 'idle';
  const drawn = <Bars state={state} />;
  const className = cx('mark', 'of-agent', size, `is-${state}`);
  return says ? (
    <svg className={className} viewBox="-3 -4 20 20" role="img" aria-label={statusWords[state]}>
      {drawn}
    </svg>
  ) : (
    <svg className={className} viewBox="-3 -4 20 20" aria-hidden="true">
      {drawn}
    </svg>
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
