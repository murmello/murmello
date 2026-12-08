import { type CSSProperties, type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx, Icon } from '../kit.tsx';
import { createStore, useStore } from '../model/store.ts';
import { ui } from '../model/ui.ts';

/** One thing a menu asked for with the mouse's other button offers. `danger` is one that ends or deletes; `note` says
 *  what it is set to now, at the row's end; `checked` makes it one of a choice, the one in effect ticked. */
export interface MenuItem {
  id: string;
  name: string;
  icon?: string;
  danger?: boolean;
  note?: string;
  checked?: boolean;
}

/** A row of colours to choose one from, under a small heading: a team's colour. */
export interface MenuSwatches {
  swatches: string;
  options: { id: string; name: string; style: CSSProperties }[];
  value: string | null;
}

/** What a menu holds: its rows, a line between groups of them, and colours. */
export type MenuEntry = MenuItem | MenuSwatches | 'line';

/** What a row of a menu goes on to, in the menu's own place: another list (who reviews, which board), or a name to type
 *  (renaming). Nothing, and the menu closes. */
export type MenuStep =
  | { label: string; items: MenuEntry[]; pick: (id: string) => MenuStep | undefined }
  | { label: string; name: string; max: number; save: (name: string) => void };

interface Asked {
  x: number;
  y: number;
  step: MenuStep;
  /** Gone on to from a row: it says what it asks, at its top. */
  onward?: boolean;
}

const asked = createStore<Asked | null>(null);

/** Opens a menu where the pointer is, in place of the system's own. */
export function openContextMenu(
  event: MouseEvent,
  label: string,
  items: MenuEntry[],
  pick: (id: string) => MenuStep | undefined,
) {
  if (!items.some((item) => item !== 'line')) return;
  event.preventDefault();
  event.stopPropagation();
  asked.set({ x: event.clientX, y: event.clientY, step: { label, items, pick } });
}

const close = () => asked.set(null);
const isSwatches = (entry: MenuEntry): entry is MenuSwatches => typeof entry === 'object' && 'swatches' in entry;

/** A name typed in the menu's place: Return keeps it, Escape or an empty or unchanged one keeps the old. */
function NameStep({ step }: { step: Extract<MenuStep, { name: string }> }) {
  const [typed, setTyped] = useState(step.name);
  const keep = () => {
    const name = typed.trim();
    close();
    if (name && name !== step.name) step.save(name);
  };
  return (
    <div className="field sm">
      <input
        type="text"
        value={typed}
        maxLength={step.max}
        aria-label={step.label}
        spellCheck={false}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') keep();
        }}
      />
    </div>
  );
}

/** The one menu asked for with the mouse's other button, over everything: kept inside the window wherever it was asked
 *  for, and gone at a press anywhere else, at Escape, and when the window is left. A row that asks more shows it in
 *  the menu's own place. */
export function ContextMenus() {
  const shown = useStore(asked, (state) => state);
  const node = useRef<HTMLDivElement>(null);
  // Another page shown, by a key or a link, takes the menu of the one before with it.
  const route = useStore(ui, (state) => state.route);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page shown closes the menu
  useEffect(() => close(), [route]);

  useEffect(() => {
    if (!shown) return;
    const away = (event: Event) => {
      if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Escape') return;
      if (event.type === 'pointerdown' && node.current?.contains(event.target as Node)) return;
      // The Escape that closes the menu closes only the menu: what is picked under it stays picked.
      if (event.type === 'keydown') event.preventDefault();
      close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', away, true);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', away, true);
      window.removeEventListener('blur', away);
    };
  }, [shown]);
  useLayoutEffect(() => {
    const menu = node.current;
    if (!menu || !shown) return;
    menu.style.left = `${Math.round(Math.max(6, Math.min(shown.x, window.innerWidth - menu.offsetWidth - 6)))}px`;
    menu.style.top = `${Math.round(Math.max(6, Math.min(shown.y, window.innerHeight - menu.offsetHeight - 6)))}px`;
    const first = menu.querySelector<HTMLElement>('input, .mi');
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, [shown]);

  if (!shown) return null;
  const { step } = shown;
  const go = (pick: (id: string) => MenuStep | undefined, id: string) => {
    const next = pick(id);
    asked.set(next ? { ...shown, step: next, onward: true } : null);
  };
  return createPortal(
    <div
      className={cx('menu ctx', 'name' in step && 'naming')}
      ref={node}
      role="menu"
      aria-label={step.label}
      style={{ left: shown.x, top: shown.y }}
    >
      {shown.onward ? <h3>{step.label}</h3> : null}
      {'name' in step ? (
        <NameStep step={step} />
      ) : (
        step.items.map((item, at) =>
          item === 'line' ? (
            <hr
              className="sep"
              // biome-ignore lint/suspicious/noArrayIndexKey: a separator is only where it stands
              key={`line-${at}`}
            />
          ) : isSwatches(item) ? (
            <div role="group" aria-label={item.swatches} key={item.swatches}>
              <h3>{item.swatches}</h3>
              <div className="swatches">
                {item.options.map((option) => (
                  <button
                    type="button"
                    className="swatch"
                    role="menuitemradio"
                    aria-checked={item.value === option.id}
                    aria-label={option.name}
                    data-tip={option.name}
                    style={option.style}
                    key={option.id}
                    onClick={() => go(step.pick, option.id)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={cx('mi', item.danger && 'danger')}
              {...(item.checked === undefined
                ? { role: 'menuitem' }
                : { role: 'menuitemradio', 'aria-checked': item.checked })}
              data-id={item.id}
              key={item.id}
              onClick={() => go(step.pick, item.id)}
            >
              {item.icon ? <Icon name={item.icon} size="sm" /> : null}
              <span className="grow">{item.name}</span>
              {item.note ? <small className="now">{item.note}</small> : null}
              {item.checked ? <Icon name="check" size="sm" /> : null}
            </button>
          ),
        )
      )}
    </div>,
    document.body,
  );
}
