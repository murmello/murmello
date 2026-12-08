import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon, IconButton } from '../kit.tsx';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import type { FoundFolder } from '../model/types.ts';
import { useSource } from '../world.tsx';

/** A folder's path with nothing after its last name: `~/code/` is `~/code`. */
export function tidyFolder(typed: string): string {
  const text = typed.trim();
  // The home folder alone is said as `~/`, which every engine takes.
  if (text === '~') return '~/';
  return text.length > 1 ? text.replace(/\/+$/, '') || '/' : text;
}

interface Offer {
  path: string;
  /** An agent was started here before. */
  used: boolean;
  repository: boolean;
}

/** A folder on the machine an agent will run on, typed as a path or found by a name. That machine's engine says what
 *  it could become: the folders beside the name being typed, or inside a folder once its `/` is typed, and for a bare
 *  name the folders under home that hold it. What the first of them adds to what was typed is written on after it,
 *  and Tab, → or Enter takes it; all of them are listed under the field. On this machine a button opens the system's
 *  own panel instead. */
export function FolderField({
  id,
  value,
  onChange,
  used,
  choose,
  machine,
}: {
  id: string;
  value: string;
  onChange: (folder: string) => void;
  /** Folders agents were started in before: offered first, until something is typed. */
  used: string[];
  /** Whether the folder can be chosen in the system's panel. */
  choose: boolean;
  /** The machine whose folders are offered. */
  machine: string;
}) {
  const source = useSource();
  const around = shell();
  // What a machine's engine found, kept with the machine: another machine's are never offered, even for a moment.
  const [answered, setAnswered] = useState<{ machine: string; folders: FoundFolder[] }>({ machine, folders: [] });
  const found = answered.machine === machine ? answered.folders : [];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [atEnd, setAtEnd] = useState(true);
  const [fits, setFits] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();

  const text = value.trim();
  const fresh = text === '' || text === '~';
  // The part of a name typed so far: only while there is one is a folder offered without being asked for.
  const begun = fresh ? '' : text.slice(text.lastIndexOf('/') + 1);
  const offers: Offer[] = fresh
    ? [
        ...used.map((path) => ({ path, used: true, repository: false })),
        ...found.filter((each) => !used.includes(each.path)).map((each) => ({ ...each, used: false })),
      ]
    : found.map((each) => ({ ...each, used: false }));
  const shown = open && offers.length > 0;
  const chosen = shown && active >= 0 ? offers[active] : undefined;
  // Written on whatever capitals were typed; taking it puts the folder's own in their place.
  const rest =
    chosen && begun && atEnd && fits && chosen.path.toLowerCase().startsWith(value.toLowerCase())
      ? chosen.path.slice(value.length)
      : '';

  // Asked again at each change. An answer that arrives after a later question was asked is dropped. While the engine
  // is still building its index, the same text is asked again shortly, for as long as it is what the field shows.
  useEffect(() => {
    let current = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const answer = (folders: FoundFolder[], first: boolean) => {
      if (!current) return;
      setAnswered({ machine, folders });
      const offered = begun && folders.length ? 0 : -1;
      setActive((at) => (first || at < 0 ? offered : at));
    };
    const ask = (first: boolean) =>
      source.folders(value, machine).then(
        (found) => {
          answer(found.folders, first);
          if (current && found.indexing) again = setTimeout(() => ask(false), 700);
        },
        () => answer([], first),
      );
    ask(true);
    return () => {
      current = false;
      clearTimeout(again);
    };
  }, [source, value, begun, machine]);

  // The list is drawn above everything, so the sheet's edge never cuts it: as wide as the field and under it, or over
  // it when there is no room under. It is shown before it is placed, for a list that is not showing has no size.
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again when its offers change, which changes its height
  useLayoutEffect(() => {
    const node = list.current;
    const field = box.current;
    if (!node) return;
    showAsPopover(node, shown);
    if (!shown || !field) return;
    node.style.width = `${Math.round(field.getBoundingClientRect().width)}px`;
    placeBy(node, field);
  }, [shown, offers.length]);
  useEffect(() => {
    if (active >= 0) list.current?.querySelector<HTMLElement>('.at')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  // A path longer than the field scrolls inside it, and what is written on after it would no longer line up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again each time the path changes
  useLayoutEffect(() => {
    const node = input.current;
    if (node) setFits(node.scrollWidth <= node.clientWidth);
  }, [value]);

  const take = (offer: Offer) => {
    // A folder used before is a whole choice. One completed from typing may be on the way to a folder inside it.
    onChange(offer.used ? offer.path : `${offer.path}/`);
    setAtEnd(true);
    // The keyboard first: a field that takes it opens its list, and whether the list stays is decided after.
    input.current?.focus();
    setOpen(!offer.used);
  };

  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!offers.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = shown ? active + step : step > 0 ? 0 : -1;
      setActive(next < 0 ? offers.length - 1 : next >= offers.length ? 0 : next);
      setOpen(true);
      return;
    }
    const ends =
      event.currentTarget.selectionStart === value.length && event.currentTarget.selectionEnd === value.length;
    const takes =
      (event.key === 'Enter' && chosen) ||
      (event.key === 'Tab' && !event.shiftKey && chosen && chosen.path !== tidyFolder(value)) ||
      (event.key === 'ArrowRight' && rest && ends);
    if (takes && chosen) {
      event.preventDefault();
      take(chosen);
    } else if (event.key === 'Escape' && shown) {
      // Escape puts the list away first; the sheet goes on the next one.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const browse = () => {
    around?.chooseFolder(tidyFolder(value) || '~').then(
      (folder) => {
        if (folder) onChange(folder);
        input.current?.focus();
        setOpen(false);
      },
      () => toast("The folder panel couldn't be opened."),
    );
  };

  return (
    <div className="field sm folder" ref={box}>
      <Icon name="folder" size="sm" />
      <span className="type">
        <input
          id={id}
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={shown}
          aria-controls={listId}
          aria-autocomplete="both"
          aria-activedescendant={chosen ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={value}
          placeholder="~"
          onChange={(event) => {
            onChange(event.target.value);
            setAtEnd(event.target.selectionStart === event.target.value.length);
            setOpen(true);
          }}
          onSelect={(event) =>
            setAtEnd(
              event.currentTarget.selectionStart === value.length && event.currentTarget.selectionEnd === value.length,
            )
          }
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={key}
        />
        {rest ? (
          <span className="onward" aria-hidden="true">
            <i>{value}</i>
            {rest}
          </span>
        ) : null}
      </span>
      {choose && around ? (
        <IconButton
          small
          icon="open"
          label={around.platform === 'darwin' ? 'Choose in Finder' : 'Browse for a folder'}
          onClick={browse}
        />
      ) : null}
      {/* A press on the list must not take the keyboard from the field, or the list would close under the pointer. */}
      <div
        className="menu picks folders"
        id={listId}
        ref={list}
        role="listbox"
        aria-label="Folders"
        popover="manual"
        hidden={!shown}
        onPointerDown={(event) => event.preventDefault()}
      >
        {shown
          ? offers.map((offer, index) => {
              const cut = offer.path.lastIndexOf('/') + 1;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                // biome-ignore lint/a11y/useFocusableInteractive: the field keeps the keyboard and moves through these with aria-activedescendant; a press is for the pointer
                <div
                  className={cx('mi', index === active && 'at')}
                  role="option"
                  id={`${listId}-${index}`}
                  aria-selected={index === active}
                  key={offer.path}
                  onClick={() => take(offer)}
                >
                  <Icon name="folder" size="sm" />
                  <span className="grow clip">
                    <span className="in">{offer.path.slice(0, cut)}</span>
                    {offer.path.slice(cut)}
                  </span>
                  {offer.used ? <small>Used before</small> : offer.repository ? <small>Repository</small> : null}
                </div>
              );
            })
          : null}
      </div>
    </div>
  );
}
