import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBy, showAsPopover } from './place.ts';

export interface Option {
  id: string;
  name: string;
  /** A few words under or after the name. */
  note?: string | undefined;
  icon?: string | undefined;
  /** A choice to make with care: its name in red, in the list and on the chip once chosen. */
  danger?: boolean | undefined;
  /** What the chip says in a narrow place instead of the name: a letter or two. */
  short?: string | undefined;
}

/** A choice of one out of a few: a chip that says what is chosen and, pressed, lists the rest right under it.
 *  The list is drawn above everything, so a sheet's edge never cuts it, and the platform closes it on Escape or a
 *  press elsewhere, before whatever it sits in. */
const looks = { chip: 'chip pick', tool: 'tb keep pick', primary: 'btn pri sm pick', icon: 'ib pick' } as const;

export function Picker({
  label,
  value,
  options,
  onPick,
  icon,
  lead,
  says,
  look = 'chip',
  search,
  onSearch,
  none,
  foot,
  small,
  disabled,
}: {
  label: string;
  value: string | null;
  options: Option[];
  onPick: (id: string) => void;
  icon?: string;
  lead?: ReactNode;
  /** Words the button always shows, for a picker that does something with the choice and holds none itself. */
  says?: string;
  look?: keyof typeof looks;
  /** A field at the top of the list that narrows it as it is typed in, saying this until then: for a long list. */
  search?: string;
  /** With `search`, for a list found elsewhere by what is typed: told what is typed when the list opens and as it
   *  changes. The options given are then the ones that fit, shown as they are, and the list opens with none yet. */
  onSearch?: (typed: string) => void;
  /** What the list says while it has nothing to show, in place of "Nothing matches". */
  none?: string;
  /** A line under the options: that there are more than these, say. */
  foot?: string;
  /** The small glyph button, for a row of them under something (the `icon` look only). */
  small?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const needle = typed.trim().toLowerCase();
  const shown =
    search && needle && !onSearch ? options.filter((option) => option.name.toLowerCase().includes(needle)) : options;
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const chosen = options.find((option) => option.id === value);

  // The list is a popover where the platform has them, and the platform says when it has closed it itself.
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);

  // Shown first, then placed: a list that is not showing has no size, and one placed without its size is put under
  // its chip even where it does not fit there.
  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, open);
    if (!open || !anchor) return;
    placeBy(node, anchor);
    // With a search the keyboard goes to it, to type at once; else to the one chosen, or the first where none is.
    if (search) field.current?.focus();
    else
      (
        node.querySelector<HTMLElement>('[aria-selected=true]') ?? node.querySelector<HTMLElement>('[role=option]')
      )?.focus();
  }, [open, search]);

  const asks = useRef(onSearch);
  asks.current = onSearch;
  useEffect(() => {
    if (open) asks.current?.(typed);
  }, [open, typed]);

  const pick = (option: string) => {
    setOpen(false);
    setTyped('');
    onPick(option);
    button.current?.focus();
  };

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        type="button"
        className={cx(looks[look], small && look === 'icon' && 'sm', open && 'open', chosen?.danger && 'danger')}
        ref={button}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={says || look === 'icon' ? label : `${label}: ${chosen?.name ?? 'none'}`}
        data-tip={look === 'icon' ? label : undefined}
        disabled={disabled || (!options.length && !onSearch)}
        onClick={() => setOpen(!open)}
      >
        {look === 'icon' ? (
          // A menu behind a glyph alone: its name is read out and shown on rest.
          <Icon name={icon ?? 'more'} {...(small ? { size: 'sm' as const } : {})} />
        ) : (
          <>
            {lead}
            {icon ? <Icon name={icon} size="sm" /> : null}
            <span className={cx('clip', !says && chosen?.short && 'long')}>{says ?? chosen?.name ?? label}</span>
            {!says && chosen?.short ? <span className="short">{chosen.short}</span> : null}
            <Icon name="down" size="sm" />
          </>
        )}
      </button>
      <div
        // A list of things to do, with no choice kept, is as wide as its words; a choice keeps its room for the tick.
        className={cx('menu picks', value === null && 'acts')}
        id={id}
        ref={list}
        role="listbox"
        aria-label={label}
        popover="auto"
        hidden={!open}
        onKeyDown={move}
      >
        {open && search ? (
          <div className="picks-search">
            <Icon name="search" size="sm" />
            <input
              ref={field}
              type="text"
              spellCheck={false}
              aria-label={search}
              placeholder={search}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                // Return takes the first that fits; Down goes into the list.
                if (event.key === 'Enter' && shown[0]) {
                  event.preventDefault();
                  pick(shown[0].id);
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  event.stopPropagation();
                  list.current?.querySelector<HTMLElement>('[role=option]')?.focus();
                }
              }}
            />
          </div>
        ) : null}
        {open && search && !shown.length ? <p className="picks-none">{none ?? 'Nothing matches'}</p> : null}
        {open
          ? shown.map((option) => (
              <button
                type="button"
                className="mi"
                role="option"
                aria-selected={option.id === value}
                tabIndex={option.id === value ? 0 : -1}
                key={option.id}
                onClick={() => pick(option.id)}
              >
                {option.icon ? <Icon name={option.icon} /> : null}
                <span className="grow">
                  <b className={cx(option.danger && 'danger')}>{option.name}</b>
                  {option.note ? <small>{option.note}</small> : null}
                </span>
                {option.id === value ? <Icon name="check" size="sm" /> : null}
              </button>
            ))
          : null}
        {open && foot && shown.length ? <p className="picks-none">{foot}</p> : null}
      </div>
    </>
  );
}
