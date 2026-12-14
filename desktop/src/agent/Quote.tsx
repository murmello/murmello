import { type RefObject, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx, Icon, useDismiss } from '../kit.tsx';
import { addQuote } from '../model/quotes.ts';
import { DictateButton, Dictated, useDictation } from './Dictate.tsx';

interface Picked {
  text: string;
  x: number;
  top: number;
  bottom: number;
}

const WIDE = 380;
const EDGE = 12;
const SETTLE = 200;
const SLACK = 48;

function pickedIn(chat: HTMLElement): Picked | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!chat.contains(range.commonAncestorContainer)) return null;
  if ([...chat.querySelectorAll('.mine')].some((mine) => range.intersectsNode(mine))) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  const box = range.getBoundingClientRect();
  return { text, x: box.left + box.width / 2, top: box.top, bottom: box.bottom };
}

export function QuoteSelection({ chat, agent }: { chat: RefObject<HTMLElement | null>; agent: string }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [quoting, setQuoting] = useState<Picked | null>(null);
  const writing = quoting !== null;
  const held = useRef(false);
  held.current = writing;
  const [note, setNote] = useState('');
  const sheet = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation(field, note, setNote);

  useEffect(() => {
    const node = chat.current;
    if (!node) return;
    let wait = 0;
    let from = node.scrollTop;
    const look = () => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => {
        if (held.current) return;
        from = node.scrollTop;
        setPicked(chat.current ? pickedIn(chat.current) : null);
      }, SETTLE);
    };
    const pressed = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.quote-bar')) return;
      window.clearTimeout(wait);
      if (!held.current) setPicked(null);
    };
    let frame = 0;
    const moved = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (Math.abs(node.scrollTop - from) > SLACK) {
          gone.current();
          return;
        }
        if (held.current) return;
        const now = chat.current ? pickedIn(chat.current) : null;
        setPicked((was) => (was && now ? { ...now, text: was.text } : null));
      });
    };
    document.addEventListener('mousedown', pressed);
    document.addEventListener('mouseup', look);
    document.addEventListener('keyup', look);
    node.addEventListener('scroll', moved, { passive: true });
    return () => {
      window.clearTimeout(wait);
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', pressed);
      document.removeEventListener('mouseup', look);
      document.removeEventListener('keyup', look);
      node.removeEventListener('scroll', moved);
    };
  }, [chat]);

  const close = () => {
    setQuoting(null);
    setNote('');
    setPicked(null);
  };
  const gone = useRef(close);
  gone.current = close;
  useDismiss(sheet, writing, close);
  useEffect(() => {
    if (writing) field.current?.focus();
  }, [writing]);

  const words = quoting ?? picked;
  if (!words) return null;
  const left = Math.min(Math.max(EDGE, words.x - WIDE / 2), window.innerWidth - WIDE - EDGE);
  const over = words.top - 8 - 150 > 0;
  const done = () => {
    const put = (said: string) => {
      addQuote(agent, words.text, said);
      document.getSelection()?.removeAllRanges();
      close();
    };
    if (dictation.active) void dictation.finish().then(put);
    else put(note);
  };

  return createPortal(
    writing ? (
      <div
        ref={sheet}
        className="quote-sheet"
        role="dialog"
        aria-label="Quote"
        style={over ? { left, bottom: window.innerHeight - words.top + 8 } : { left, top: words.bottom + 8 }}
      >
        <blockquote>{words.text}</blockquote>
        <div className={cx('box-text', dictation.active && 'dictating')}>
          <textarea
            ref={field}
            rows={1}
            value={dictation.shown.text}
            placeholder={dictation.listening ? 'Listening…' : 'Add to it, or Return to quote it as it is'}
            aria-label="What to add to the quote"
            spellCheck={!dictation.active}
            onChange={(event) => (dictation.active ? dictation.typed(event.target.value) : setNote(event.target.value))}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                done();
              }
            }}
          />
          {dictation.active ? <Dictated dictation={dictation} field={field} /> : null}
        </div>
        <DictateButton dictation={dictation} />
        <button
          type="button"
          className="quote-add"
          aria-label="Put it in the reply box"
          data-tip="Put it in the reply box"
          onClick={done}
        >
          <Icon name="return" size="sm" />
        </button>
      </div>
    ) : (
      <div className="quote-bar" style={{ left: words.x, top: words.top - 8 }}>
        <button
          type="button"
          onPointerDown={(event) => {
            event.preventDefault();
            setQuoting(words);
          }}
          onClick={() => setQuoting(words)}
        >
          Quote
        </button>
      </div>
    ),
    document.body,
  );
}
