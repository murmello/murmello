import { type ReactNode, type RefObject, useMemo, useState } from 'react';
import { Icon, IconButton } from '../kit.tsx';
import { byLine, type Found, findIn, type Hit } from '../model/changes-find.ts';
import type { ChangedFile } from '../model/types.ts';

/** Find in Changes as the pane keeps it: the words being looked for, every place they stand in the files
 *  (`model/changes-find.ts`), and the one find is on. Until the person goes to a place, find is on the first one in
 *  or after the file at the top of what shows (`top`), so going on starts from where they are reading, not from the
 *  first file. `order` is the order a file's lines are drawn in, where it is not their own. */
export function useFind(files: readonly ChangedFile[], order?: (file: ChangedFile) => readonly number[]) {
  const [state, setState] = useState<{ words: string; top: number; at: number | null } | null>(null);
  const words = state?.words ?? '';
  const top = state?.top ?? 0;
  const found = useMemo(() => findIn(files, words, order), [files, words, order]);
  const hits = useMemo(() => byLine(found), [found]);
  const first = useMemo(() => {
    const places = new Map(files.map((file, place) => [file.path, place]));
    return Math.max(
      0,
      found.findIndex((each) => (places.get(each.path) ?? 0) >= top),
    );
  }, [files, found, top]);
  const at = found.length ? Math.min(state?.at ?? first, found.length - 1) : -1;
  return {
    shown: state !== null,
    words,
    count: found.length,
    /** The place find is on among all that was found, or -1 when nothing was. */
    at,
    hits,
    open: () => setState((now) => now ?? { words: '', top: 0, at: null }),
    close: () => setState(null),
    type: (typed: string, topFile: number) => setState({ words: typed, top: topFile, at: null }),
    /** Goes to the place after the one find is on (1) or the one before (-1), around the ends, and answers it. The
     *  first time on after the words change goes to the place find is on already, which has not been gone to yet. */
    step(by: 1 | -1): Found | undefined {
      if (!state || !found.length) return undefined;
      const next = state.at === null && by > 0 ? at : (at + by + found.length) % found.length;
      setState({ ...state, at: next });
      return found[next];
    },
  };
}

/** A text with the places found in it marked, the one find is on (`at`) more strongly. */
export function marked(text: string, hits: Hit[] | undefined, at: number): ReactNode {
  if (!hits) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const hit of hits) {
    parts.push(
      text.slice(from, hit.from),
      <mark className={hit.n === at ? 'at' : undefined} key={hit.n}>
        {text.slice(hit.from, hit.to)}
      </mark>,
    );
    from = hit.to;
  }
  parts.push(text.slice(from));
  return parts;
}

/** Find's bar, under the tab's tools: the words, which place of how many find is on, the place before and the one
 *  after, and closing. Return goes on to the next place, with Shift back to the one before; Escape closes the bar. */
export function FindBar({
  field,
  words,
  at,
  count,
  type,
  step,
  close,
}: {
  field: RefObject<HTMLInputElement | null>;
  words: string;
  at: number;
  count: number;
  type: (words: string) => void;
  step: (by: 1 | -1) => void;
  close: () => void;
}) {
  return (
    <div
      className="tbar findbar"
      role="search"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <div className="field sm">
        <Icon name="search" size="sm" />
        <input
          ref={field}
          type="text"
          // biome-ignore lint/a11y/noAutofocus: a sheet or search opened on purpose: the keyboard goes where its typing goes
          autoFocus
          value={words}
          placeholder="Find in changes"
          aria-label="Find in changes"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          }}
        />
        {words ? <small role="status">{count ? `${at + 1} of ${count}` : 'No matches'}</small> : null}
      </div>
      <IconButton small icon="up" label="Previous match" keys="⇧↩" disabled={!count} onClick={() => step(-1)} />
      <IconButton small icon="down" label="Next match" keys="↩" disabled={!count} onClick={() => step(1)} />
      <IconButton small icon="x" label="Close find" keys="Esc" onClick={close} />
    </div>
  );
}
