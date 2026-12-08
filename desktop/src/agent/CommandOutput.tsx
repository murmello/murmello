import { useEffect, useState } from 'react';
import { cx, IconButton } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { FOLDED_LINES, outputForm, outputText } from '../model/commands.ts';
import { Prose } from './Prose.tsx';

/** Copies words; its glyph is a tick for a moment after. */
export function CopyText({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      icon={copied ? 'check' : 'copy'}
      label={copied ? 'Copied' : label}
      small
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => toast('It couldn’t be copied.'),
        )
      }
    />
  );
}

/**
 * What a command said back, in a quiet card under the person's command: headed by the command in the code face, its
 * text as Markdown when it is written so, in the code face keeping its columns when it is laid out with spaces, else
 * as plain lines. Past a dozen lines it is folded, with Show all under it.
 */
export function CommandOutput({ name, text, rise }: { name: string; text: string; rise?: string | false }) {
  const said = outputText(text);
  const form = outputForm(said);
  const long = said.split('\n').length > FOLDED_LINES;
  const [open, setOpen] = useState(false);
  return (
    <section className={cx('cmd-out', long && !open && 'folded', rise)} aria-label={`What ${name} said`}>
      <header>
        <code>{name}</code>
        <span className="grow" />
        <CopyText text={said} />
      </header>
      <div className={cx('cmd-body', form)}>{form === 'markdown' ? <Prose text={said} /> : <pre>{said}</pre>}</div>
      {long ? (
        <button type="button" className="cmd-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all'}
        </button>
      ) : null}
    </section>
  );
}
