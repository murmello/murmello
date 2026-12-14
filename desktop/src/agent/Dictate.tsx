import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cx, Icon } from '../kit.tsx';
import { BARS, type DictationProblem, type Listening, listen } from '../lib/dictation.ts';
import { playCue } from '../lib/dictation-sounds.ts';
import { toast } from '../lib/toast.tsx';
import { moved, placed, type Shown, shown, typed } from '../model/dictated.ts';

const WORD_EVERY = 90;
const WORD_WAITS = 700;

const WHY: Partial<Record<DictationProblem, string>> = {
  no_shell: 'Dictation needs Murmello’s app on a Mac.',
  unsupported: 'This build of Murmello has no dictation.',
  microphone: 'Murmello may not hear the microphone. Allow it in System Settings → Privacy & Security → Microphone.',
  unsupported_system: 'Dictation needs macOS 26 or later.',
  unsupported_language: 'macOS has no speech recognition on this Mac for your language.',
  failed: 'Dictation stopped: macOS’s speech recognition failed.',
};

interface Fresh {
  from: number;
  to: number;
}

interface View {
  phase: 'idle' | 'starting' | 'listening' | 'settling';
  at: number | null;
  unsettled: string;
  fresh: Fresh | null;
  phrase: number;
}

const idle: View = { phase: 'idle', at: null, unsettled: '', fresh: null, phrase: 0 };

export interface Dictation {
  listening: boolean;
  active: boolean;
  shown: Shown;
  fresh: Fresh | null;
  phrase: number;
  button: RefObject<HTMLButtonElement | null>;
  toggle(): void;
  finish(): Promise<string>;
  typed(next: string): void;
}

export function useDictation(
  field: RefObject<HTMLTextAreaElement | null>,
  draft: string,
  write: (next: string) => void,
): Dictation {
  const [view, setView] = useState(idle);
  const button = useRef<HTMLButtonElement>(null);
  const listening = useRef<Listening | null>(null);
  const ended = useRef<((draft: string) => void)[]>([]);
  const now = useRef({ draft, write, view });
  now.current.draft = draft;
  now.current.write = write;

  const show = (next: string, changed: Partial<View>, caret?: (box: HTMLTextAreaElement) => void) => {
    const state = now.current;
    const view = { ...state.view, ...changed };
    const differs = next !== state.draft;
    state.draft = next;
    state.view = view;
    flushSync(() => {
      if (differs) state.write(next);
      setView(view);
    });
    const box = field.current;
    if (box && caret) caret(box);
  };

  const shownNow = () => {
    const { draft, view } = now.current;
    return shown(draft, view.at ?? draft.length, view.unsettled);
  };

  const heard = (settled: string, unsettled: string) => {
    const state = now.current;
    const box = field.current;
    let { draft } = state;
    let { at, fresh, phrase } = state.view;
    let was = shownNow();
    const selected = box ? ([box.selectionStart, box.selectionEnd] as const) : null;
    const words = unsettled.trim();
    const begins = at === null;
    if (at === null) {
      if (!words && !settled.trim()) return;
      const from = Math.min(selected?.[0] ?? draft.length, draft.length);
      const to = Math.min(selected?.[1] ?? draft.length, draft.length);
      draft = draft.slice(0, from) + draft.slice(to);
      at = from;
      was = { text: draft, from, to: from };
      if (fresh && fresh.to > from) fresh = null;
    }
    if (settled.trim()) {
      const put = placed(draft, at, settled);
      fresh = { from: at, to: put.end };
      draft = put.text;
      at = put.end;
      phrase += 1;
    }
    const after = shown(draft, at, words);
    show(draft, { at: words ? at : null, unsettled: words, fresh, phrase }, (box) => {
      if (!selected) return;
      const replaced = begins && selected[0] !== selected[1];
      const place = (index: number) => (replaced ? after.to : moved(index, was, after, Boolean(settled.trim())));
      box.setSelectionRange(place(selected[0]), place(selected[1]));
      if (place(selected[1]) === after.to) follow(box);
    });
  };

  const over = (problem: DictationProblem | null) => {
    listening.current = null;
    const state = now.current;
    const { at, unsettled } = state.view;
    const settled = at === null ? state.draft : placed(state.draft, at, unsettled).text;
    if (state.view.phase === 'listening') playCue('stop');
    level(button.current, field.current, null);
    show(settled, { ...idle, phrase: state.view.phrase });
    const why = problem ? WHY[problem] : undefined;
    if (why) toast(why, 5000);
    for (const tell of ended.current.splice(0)) tell(settled);
  };

  const finish = (): Promise<string> =>
    new Promise((tell) => {
      const state = now.current;
      if (state.view.phase === 'idle' || !listening.current) return tell(state.draft);
      ended.current.push(tell);
      if (state.view.phase !== 'listening') return;
      playCue('stop');
      level(button.current, field.current, null);
      show(state.draft, { phase: 'settling' });
      listening.current.finish();
    });

  const start = async () => {
    const box = field.current;
    if (!box || now.current.view.phase !== 'idle') return;
    show(now.current.draft, { phase: 'starting' });
    const began = await listen({
      heard,
      level: (bands, overall) => level(button.current, field.current, { bands, overall }),
      preparing: () => toast('macOS is fetching its speech model, this once. Your words appear when it is here.', 8000),
      quiet: () => void finish(),
      ended: over,
    });
    if (typeof began === 'string') {
      show(now.current.draft, { phase: 'idle' });
      const why = WHY[began];
      if (why) toast(why, 5000);
      return;
    }
    if (!field.current) return began.cancel();
    listening.current = began;
    playCue('start');
    show(now.current.draft, { phase: 'listening' });
  };

  useEffect(
    () => () => {
      const state = now.current;
      listening.current?.cancel();
      listening.current = null;
      if (state.view.at !== null) state.write(placed(state.draft, state.view.at, state.view.unsettled).text);
    },
    [],
  );

  const hears = view.phase === 'listening';
  useEffect(() => {
    if (!hears) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void finish();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  return {
    listening: hears,
    active: view.phase === 'listening' || view.phase === 'settling',
    shown: shown(draft, view.at ?? draft.length, view.unsettled),
    fresh: view.fresh,
    phrase: view.phrase,
    button,
    toggle: () => {
      if (now.current.view.phase === 'listening') void finish();
      else {
        field.current?.focus();
        void start();
      }
    },
    finish,
    typed: (next) => {
      const state = now.current;
      const box = field.current;
      const was = shownNow();
      const caret = box?.selectionStart ?? next.length;
      const change = typed(state.draft, was, next);
      const at = state.view.at === null ? null : change.at;
      const after = shown(change.text, at ?? change.text.length, state.view.unsettled);
      show(change.text, { at, fresh: null }, (box) => {
        const place = change.after ? after.to + (caret - was.to) : Math.min(caret, after.from);
        if (box.selectionStart !== place || box.selectionEnd !== place) box.setSelectionRange(place, place);
      });
    },
  };
}

function level(
  button: HTMLButtonElement | null,
  field: HTMLTextAreaElement | null,
  sound: { bands: readonly number[]; overall: number } | null,
): void {
  const box = field?.closest<HTMLElement>('.box');
  if (!sound) {
    box?.style.removeProperty('--voice');
    return;
  }
  button?.querySelectorAll<HTMLElement>('.dictate-bars i').forEach((bar, index) => {
    bar.style.setProperty('--level', (sound.bands[index] ?? 0).toFixed(3));
  });
  box?.style.setProperty('--voice', sound.overall.toFixed(3));
}

function follow(box: HTMLTextAreaElement): void {
  const end = box.parentElement?.querySelector<HTMLElement>('.dictated .lead');
  if (!end) return;
  const bottom = end.offsetTop + end.offsetHeight;
  if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  else if (end.offsetTop < box.scrollTop) box.scrollTop = end.offsetTop;
}

export function DictateButton({ dictation }: { dictation: Dictation }) {
  const { listening } = dictation;
  return (
    <button
      ref={dictation.button}
      type="button"
      className={cx('ib dictate', listening && 'listening')}
      aria-pressed={listening}
      aria-label={listening ? 'Stop dictating' : 'Dictate'}
      data-tip={listening ? 'Stop dictating' : 'Dictate'}
      onMouseDown={(event) => event.preventDefault()}
      onClick={dictation.toggle}
    >
      {listening ? (
        <span className="dictate-bars" aria-hidden="true">
          {Array.from({ length: BARS }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the bars are fixed, never reordered
            <i key={index} />
          ))}
        </span>
      ) : (
        <Icon name="mic" />
      )}
    </button>
  );
}

export function Dictated({ dictation, field }: { dictation: Dictation; field: RefObject<HTMLTextAreaElement | null> }) {
  const over = useRef<HTMLDivElement>(null);
  const { text, from, to } = dictation.shown;
  const { fresh, phrase } = dictation;

  useLayoutEffect(() => {
    const box = field.current;
    const drawn = over.current;
    if (!box || !drawn) return;
    const fit = () => {
      drawn.style.right = `${box.offsetWidth - box.clientWidth}px`;
      drawn.scrollTop = box.scrollTop;
    };
    fit();
    box.addEventListener('scroll', fit);
    return () => box.removeEventListener('scroll', fit);
  });

  const turns = useRef({ waits: [] as number[], next: 0 });
  const waits: number[] = [];
  const clock = performance.now();
  let next = turns.current.next;
  const words = text
    .slice(from, to)
    .split(/(\s+)/)
    .map((piece, index) => {
      if (!piece.trim()) return piece;
      let wait = turns.current.waits[waits.length];
      if (wait === undefined) {
        const starts = Math.min(Math.max(clock, next), clock + WORD_WAITS);
        next = starts + WORD_EVERY;
        wait = Math.round(starts - clock);
      }
      waits.push(wait);
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: a word is the one at its place, as said above
        <span key={index} style={{ animationDelay: `${wait}ms` }}>
          {piece}
        </span>
      );
    });
  useLayoutEffect(() => {
    turns.current = { waits, next };
  });

  const settled = fresh && fresh.to <= from ? fresh : null;
  return (
    <div className="dictated" ref={over} aria-hidden="true">
      {settled ? (
        <>
          {text.slice(0, settled.from)}
          <span className="settled" key={phrase}>
            {text.slice(settled.from, settled.to)}
          </span>
          {text.slice(settled.to, from)}
        </>
      ) : (
        text.slice(0, from)
      )}
      <span className="unsettled">{words}</span>
      <span className="lead" />
      {text.slice(to)}
      {'\u200b'}
    </div>
  );
}
