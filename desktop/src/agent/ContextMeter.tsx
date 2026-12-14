import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBy, showAsPopover } from '../lib/place.ts';
import type { ContextUsage } from '../model/types.ts';
import { useSource, useWorld } from '../world.tsx';

export function tokens(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

export const usedWords = (context: ContextUsage) =>
  `${tokens(context.used)} / ${tokens(context.size)} (${share(context.used, context.size)}%)`;

const HUES: Record<string, number> = {
  'System prompt': 1,
  'System tools': 2,
  'MCP tools': 3,
  'Custom agents': 4,
  'Memory files': 5,
  Skills: 6,
  Messages: 7,
};
const SPARE = [8, 9];
const hueOf = (name: string, unnamed: number) => HUES[name] ?? SPARE[unnamed % SPARE.length]!;

function coloured(context: ContextUsage) {
  let unnamed = 0;
  return (context.parts ?? [])
    .filter((part) => part.kind === 'used')
    .map((part) => ({ ...part, hue: hueOf(part.name, HUES[part.name] ? 0 : unnamed++) }));
}

export function ContextMeter({ agent }: { agent: string }) {
  const source = useSource();
  const context = useWorld((world) => world.conversations[agent]?.context);
  const tells = useWorld((world) => world.conversations[agent]?.tellsContext ?? false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again as what fills it arrives, for the list grows
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && button.current) placeBy(node, button.current);
  }, [open, context]);
  useEffect(() => {
    if (open && tells) source.askContext?.(agent);
  }, [open, tells, agent, source]);

  if (!context) return null;
  const percent = share(context.used, context.size);
  const round = 2 * Math.PI * 7;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={cx('chip pick ctx-meter', open && 'open', percent >= 80 && 'full')}
        aria-label={`Context ${percent}% full. Show what fills it`}
        data-tip={`${tokens(context.used)} of ${tokens(context.size)} tokens of context`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <svg className="long" width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
          <circle cx="9" cy="9" r="7" className="ctx-ring" />
          <circle
            cx="9"
            cy="9"
            r="7"
            className="ctx-fill"
            strokeDasharray={`${(round * Math.max(percent, 2)) / 100} ${round}`}
            transform="rotate(-90 9 9)"
          />
        </svg>
        {`${percent}%`}
      </button>
      <div className="menu picks ctx-menu" id={id} ref={list} popover="auto">
        {open ? (
          <>
            <header className="ctx-head">
              <b>Context</b>
              <span>{usedWords(context)}</span>
            </header>
            <Breakdown context={context} tells={tells} />
          </>
        ) : null}
      </div>
    </>
  );
}

export function Breakdown({ context, tells }: { context: ContextUsage; tells: boolean }) {
  const used = coloured(context);
  const rest = (context.parts ?? []).filter((part) => part.kind !== 'used');
  const buffer = rest.filter((part) => part.kind === 'buffer').reduce((sum, part) => sum + part.tokens, 0);
  const width = (count: number) => `${(Math.max(0, count) / context.size) * 100}%`;
  return (
    <>
      <div className="ctx-bar" role="img" aria-label={`${share(context.used, context.size)}% of the context is in use`}>
        {used.length ? (
          used.map((part) => (
            <i key={part.name} className={`ctx-hue-${part.hue}`} style={{ width: width(part.tokens) }} />
          ))
        ) : (
          <i className="ctx-hue-7" style={{ width: width(context.used) }} />
        )}
        {buffer ? <i className="ctx-buffer" style={{ width: width(buffer) }} /> : null}
      </div>
      {context.parts ? (
        <>
          <ul className="ctx-rows">
            {used.map((part) => (
              <li key={part.name}>
                <i className={`ctx-hue-${part.hue}`} />
                <span className="grow">{part.name}</span>
                <span>{tokens(part.tokens)}</span>
                <small>{`${share(part.tokens, context.size)}%`}</small>
              </li>
            ))}
            {rest.map((part) => (
              <li key={part.name} className="quiet">
                <i className={part.kind} />
                <span className="grow">{part.name}</span>
                <span>{tokens(part.tokens)}</span>
                <small>{`${share(part.tokens, context.size)}%`}</small>
              </li>
            ))}
          </ul>
          <Group
            title="Memory files"
            rows={(context.files ?? []).map((file) => ({ name: file.path, tokens: file.tokens }))}
          />
          <Group title="MCP servers’ tools" rows={context.servers ?? []} />
          <Group title="Skills" rows={context.skills ?? []} />
        </>
      ) : (
        <p className="ctx-wait">{tells ? 'Reading what fills it…' : 'This agent can’t say what fills it yet.'}</p>
      )}
    </>
  );
}

function Group({ title, rows }: { title: string; rows: { name: string; tokens: number }[] }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.tokens - a.tokens);
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  return (
    <section className={cx('ctx-group', open && 'open')}>
      <button type="button" className="ctx-group-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'down' : 'right'} size="sm" />
        <span className="grow">{title}</span>
        <small>{rows.length}</small>
        <span>{tokens(total)}</span>
      </button>
      {open ? (
        <ul className="ctx-rows">
          {sorted.map((row) => (
            <li key={row.name}>
              <span className="grow clip" data-tip={row.name}>
                {row.name.replace(/^\/Users\/[^/]+/, '~')}
              </span>
              <span>{tokens(row.tokens)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
