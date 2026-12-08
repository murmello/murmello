import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon, IconButton, useDismiss } from '../kit.tsx';
import { showAsPopover } from '../lib/place.ts';
import { askThumbnail, previews } from '../model/attached.ts';
import type { PickedElement } from '../model/elements.ts';
import { useStore } from '../model/store.ts';
import { useSource } from '../world.tsx';

/** What a chip shows of an element: as picked, or as read back from a message sent. */
export type ShownElement = Omit<PickedElement, 'id'>;

/** How long the pointer rests on a chip before its card shows, and stays off it and the card before the card goes. */
const REST = 350;
const LEAVE = 180;
/** How far the card stands from its chip, and the least it keeps from the window's edges. */
const GAP = 6;
const EDGE = 8;

/** Puts the card by its chip: over it where all of it fits there or there is more room over than under, else under
 *  it; across, from the chip's left edge, inside the window. It is held by its edge on the chip's side, so a card that
 *  grows (its screenshot come, more details shown) grows away from the chip and never over it. */
function placeCard(card: HTMLElement, chip: HTMLElement): void {
  const from = chip.getBoundingClientRect();
  const over = from.top - GAP - EDGE;
  const under = window.innerHeight - from.bottom - GAP - EDGE;
  const up = card.offsetHeight <= over || over >= under;
  card.style.maxHeight = `${Math.floor(Math.max(up ? over : under, 0))}px`;
  card.style.left = `${Math.round(Math.max(EDGE, Math.min(from.left, window.innerWidth - card.offsetWidth - EDGE)))}px`;
  card.style.top = up ? 'auto' : `${Math.round(from.bottom + GAP)}px`;
  card.style.bottom = up ? `${Math.round(window.innerHeight - from.top + GAP)}px` : 'auto';
}

/**
 * An element picked on a Web tab's page, as it goes with a message: its opening tag, in the reply box (with a remove
 * button) and in the message sent. Resting on it shows a card of what goes with it: its screenshot, the element and its
 * text, and under Show more its selector, page, size and HTML. A press keeps the card until a press elsewhere or Esc.
 */
export function ElementChip({ element, agent, remove }: { element: ShownElement; agent: string; remove?: () => void }) {
  const source = useSource();
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState(false);
  const [more, setMore] = useState(false);
  const around = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();
  const picture = element.picture;
  const preview = useStore(previews, (all) => (picture ? all[picture] : undefined));

  // A message from before a reload has no picture drawn in this window: the system's thumbnail of its screenshot.
  useEffect(() => {
    const thumbnail = source.thumbnail;
    if (open && picture && !preview && thumbnail) askThumbnail(picture, () => thumbnail(agent, picture));
  }, [open, picture, preview, source, agent]);
  useLayoutEffect(() => {
    const node = card.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && chip.current) placeCard(node, chip.current);
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const close = () => {
    setOpen(false);
    setKept(false);
    setMore(false);
  };
  useDismiss(around, kept, close);
  const rests = () => {
    window.clearTimeout(timer.current);
    if (!open) timer.current = window.setTimeout(() => setOpen(true), REST);
  };
  const leaves = () => {
    window.clearTimeout(timer.current);
    if (!kept) timer.current = window.setTimeout(close, LEAVE);
  };
  const press = () => {
    window.clearTimeout(timer.current);
    if (kept) return close();
    setOpen(true);
    setKept(true);
  };

  const details: [string, string, boolean][] = [
    ['Selector', element.selector, true],
    ['Page', element.address, false],
    ['Size', `${element.width} × ${element.height}`, false],
    ['HTML', element.html, true],
  ];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: resting the pointer on the chip or its card keeps the card; the chip's button reaches it from the keyboard
    <span className="element" ref={around} onMouseEnter={rests} onMouseLeave={leaves}>
      <button
        type="button"
        className={cx('element-chip', open && 'open')}
        ref={chip}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Element ${element.tag}`}
        onClick={press}
        onFocus={rests}
        onBlur={leaves}
      >
        <Icon name="pointer" size="sm" />
        <span className="clip mono">{element.tag}</span>
      </button>
      {remove ? <IconButton icon="x" small label="Remove the element" onClick={remove} /> : null}
      <div
        className="menu element-card"
        id={id}
        ref={card}
        popover="manual"
        role="group"
        aria-label="The element"
        onMouseEnter={() => window.clearTimeout(timer.current)}
      >
        {open ? (
          <>
            <header>
              <Icon name="pointer" size="sm" />
              Included with your message
            </header>
            {preview?.kind === 'picture' ? <img src={preview.url} alt={`Screenshot of ${element.tag}`} /> : null}
            <dl>
              <div>
                <dt>Element</dt>
                <dd className="mono">{element.tag}</dd>
              </div>
              {element.text ? (
                <div>
                  <dt>Text</dt>
                  <dd className="words">{element.text}</dd>
                </div>
              ) : null}
              {more
                ? details.map(([name, value, code]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd className={cx(code && 'mono', name === 'HTML' && 'html')}>{value}</dd>
                    </div>
                  ))
                : null}
            </dl>
            <button type="button" className="element-more" aria-expanded={more} onClick={() => setMore(!more)}>
              <Icon name={more ? 'down' : 'right'} size="sm" />
              {more ? 'Show fewer details' : `Show ${details.length} more details`}
            </button>
          </>
        ) : null}
      </div>
    </span>
  );
}
