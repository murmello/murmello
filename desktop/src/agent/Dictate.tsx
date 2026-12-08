import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cx, Icon } from '../kit.tsx';
import { BARS, type DictationProblem, type Listening, listen } from '../lib/dictation.ts';
import { playCue } from '../lib/dictation-sounds.ts';
import { toast } from '../lib/toast.tsx';
import { moved, placed, type Shown, shown, typed } from '../model/dictated.ts';

/** The recognizer tells its words in bursts, about one a second. They are shown one after another this far apart,
 *  about the pace of speech, so they flow in as they were spoken; a word waits its turn no longer than `WORD_WAITS`. */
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

/** The words just settled, as a stretch of the draft, so they are seen to settle. */
interface Fresh {
  from: number;
  to: number;
}

interface View {
  phase: 'idle' | 'starting' | 'listening' | 'settling';
  /** Where the unsettled words go in the draft; null when there are none, and the next ones go at the caret. */
  at: number | null;
  unsettled: string;
  fresh: Fresh | null;
  /** Counts the phrases settled, so each one's words are new to the page. */
  phrase: number;
}

const idle: View = { phase: 'idle', at: null, unsettled: '', fresh: null, phrase: 0 };

/** Dictation in a reply box, as the box sees it. */
export interface Dictation {
  /** The microphone is heard. */
  listening: boolean;
  /** Listening, or over with its last words still settling: until it is not, the box shows `shown`. */
  active: boolean;
  /** What the box shows: the draft, with the words not settled yet at the place they will go. */
  shown: Shown;
  fresh: Fresh | null;
  phrase: number;
  button: RefObject<HTMLButtonElement | null>;
  /** The button's press: starts listening, or finishes. */
  toggle(): void;
  /** Stops listening, and answers the draft once every word heard is in it. */
  finish(): Promise<string>;
  /** The person changed what the box shows, by typing or deleting, while it was active. */
  typed(next: string): void;
}

/**
 * Dictation in a reply box, by the speech recognizer macOS has on the computer. While it listens, the words appear in
 * the box as they are spoken, grey where they will go, since the recognizer may still change them; a phrase it has
 * settled turns into the draft's own text. Murmello's own two sounds say that listening began and ended. The button
 * pressed again, Escape, sending, or a long silence ends it, and the words still grey settle into the draft.
 *
 * `draft` is the box's text and `write` replaces it. The words go in at the caret, as typing would; the person can
 * type meanwhile, anywhere but in the grey words.
 */
export function useDictation(
  field: RefObject<HTMLTextAreaElement | null>,
  draft: string,
  write: (next: string) => void,
): Dictation {
  const [view, setView] = useState(idle);
  const button = useRef<HTMLButtonElement>(null);
  const listening = useRef<Listening | null>(null);
  const ended = useRef<((draft: string) => void)[]>([]);
  // What the handlers below go by, whenever they run: the draft and the view as they are now.
  const now = useRef({ draft, write, view });
  now.current.draft = draft;
  now.current.write = write;

  /** Shows a new draft and a new view at once; `caret` then puts the caret where it goes in what the box shows. */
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
      // A phrase begins: at the caret, in place of what is selected, as typing would go.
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
    // The stretch the words not settled yet take now; with none, the place the settled ones end.
    const after = shown(draft, at, words);
    show(draft, { at: words ? at : null, unsettled: words, fresh, phrase }, (box) => {
      if (!selected) return;
      const replaced = begins && selected[0] !== selected[1];
      const place = (index: number) => (replaced ? after.to : moved(index, was, after, Boolean(settled.trim())));
      box.setSelectionRange(place(selected[0]), place(selected[1]));
      // The box follows the words as they pass its last line, while the caret leads them.
      if (place(selected[1]) === after.to) follow(box);
    });
  };

  /** Listening is over. Words still unsettled (the recognizer gave up, or took too long) go in as they stand. */
  const over = (problem: DictationProblem | null) => {
    listening.current = null;
    const state = now.current;
    const { at, unsettled } = state.view;
    // The box shows the same characters before and after, so its caret stays where it is.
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
    // The box was left (another agent, another screen) while the microphone opened.
    if (!field.current) return began.cancel();
    listening.current = began;
    playCue('start');
    show(now.current.draft, { phase: 'listening' });
  };

  // Ends with the box: what is still grey goes into the draft as it stands.
  useEffect(
    () => () => {
      const state = now.current;
      listening.current?.cancel();
      listening.current = null;
      if (state.view.at !== null) state.write(placed(state.draft, state.view.at, state.view.unsettled).text);
    },
    [],
  );

  // Escape ends it wherever the keyboard is.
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

/** Draws the voice's sound: each of the button's bars as tall as its band is loud, and the box's ring as wide as all
 *  of them together, as CSS variables. `null` is silence: the drawing is taken away. */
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

/** Scrolls a box that has more lines than it shows so the end of the unsettled words is in sight. */
function follow(box: HTMLTextAreaElement): void {
  const end = box.parentElement?.querySelector<HTMLElement>('.dictated .lead');
  if (!end) return;
  const bottom = end.offsetTop + end.offsetHeight;
  if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  else if (end.offsetTop < box.scrollTop) box.scrollTop = end.offsetTop;
}

/**
 * The microphone in a reply box's row of tools. Listening, the button is the voice: four bars, each as tall as its
 * band of the sound is loud, and the box glows with it.
 */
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
      // The press leaves the keyboard, and so the caret, where it is in the box.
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

/**
 * What a box shows while dictation is active, drawn over its field. A field draws all its text in one colour, so
 * while words are heard the field's own text is clear (it still holds the caret, the selection and the typing) and
 * this draws the same text over it, line for line: the draft as it is, the words not settled yet in grey, each
 * appearing as it is heard, and the phrase just settled turning from grey to the draft's colour.
 */
export function Dictated({ dictation, field }: { dictation: Dictation; field: RefObject<HTMLTextAreaElement | null> }) {
  const over = useRef<HTMLDivElement>(null);
  const { text, from, to } = dictation.shown;
  const { fresh, phrase } = dictation;

  // Laid exactly over the field's text: beside the field's scrollbar where it shows one, and scrolled as it is.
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

  // Each new word waits its turn after the one before it, so a burst of words arrives as speech does. A word is the
  // one at its place among the unsettled words, whatever it reads, so one the recognizer changes is not new; and it
  // keeps the wait it was given, since changing that would start its appearing again.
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
      {/* A last line that is empty is a line all the same, as it is in the field. */}
      {'\u200b'}
    </div>
  );
}
