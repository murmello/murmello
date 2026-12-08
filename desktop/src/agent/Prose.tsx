import { createContext, memo, type ReactNode, useContext, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../kit.tsx';
import { proseParts } from '../model/prose-parts.ts';
import { runInShell } from '../model/run-in-shell.ts';
import { linesOf } from '../model/syntax.ts';
import { openLink } from '../model/web-pages.ts';
import { Tokens } from '../utility/Markdown.tsx';
import { useSource } from '../world.tsx';
import { FileCode, openFile, openWords, useFile } from './FileLinks.tsx';

/** The agent whose words these are: a shell block's Run types into a new shell beside it. */
const Speaker = createContext<string | null>(null);

/** The languages a block can be run as, in a shell beside the agent. */
const SHELLS = new Set(['bash', 'sh', 'zsh', 'shell', 'console', 'shellscript']);

/** A fenced block's bar: its language, Copy, and for a shell's commands, Run. */
function CodeBar({ language, text }: { language: string | null; text: string }) {
  const source = useSource();
  const agent = useContext(Speaker);
  const [copied, setCopied] = useState(false);
  const runnable = !!agent && !!language && SHELLS.has(language.toLowerCase());
  const copy = () =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  return (
    <div className="prose-bar">
      {language ? <span className="prose-lang">{language}</span> : null}
      <span className="grow" />
      {runnable ? (
        <button
          type="button"
          className="prose-act"
          data-tip="Run in a new shell beside the agent"
          aria-label="Run in a new shell"
          onClick={() => agent && runInShell(source, agent, text)}
        >
          <Icon name="play" size="sm" />
        </button>
      ) : null}
      <button
        type="button"
        className={`prose-act${copied ? ' done' : ''}`}
        data-tip={copied ? 'Copied' : 'Copy'}
        aria-label={copied ? 'Copied' : 'Copy'}
        onClick={copy}
      >
        <Icon name={copied ? 'check' : 'copy'} size="sm" />
      </button>
    </div>
  );
}

/** A fenced block's language as a file's ending the code colours know: `ts`, `py`, `json`, `sh`… */
const endingOf = (className: string | undefined) => /language-([\w+-]+)/.exec(className ?? '')?.[1] ?? 'txt';

/** Code in a reply: inline as `code`, a fenced block in the colours its language takes, with its language named. */
/** A link an agent wrote. One to a file of its own opens it: a picture big, anything else in its Files tab. Of the
 *  rest only an address on the web opens, in a Web tab beside the agent or in the person's browser, as the Web tab's
 *  settings say (`openLink`). */
function Link({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  const agent = useContext(Speaker);
  const file = useFile(agent, href ?? '', true);
  return (
    <a
      href={href}
      {...(file ? { 'data-tip': openWords(file) } : {})}
      onClick={(event) => {
        event.preventDefault();
        if (file && agent) openFile(agent, file);
        else if (href) openLink(agent, href);
      }}
    >
      {children}
    </a>
  );
}

/** A code span in a reply: one that names a file of the speaker's opens it. */
function Span({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <FileCode agent={useContext(Speaker)} text={text}>
      {children}
    </FileCode>
  );
}

const parts: Components = {
  a: Link,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children ?? '');
    // A fenced block ends with its line break; an inline span never holds one.
    if (!className && !text.includes('\n')) return <Span text={text}>{children}</Span>;
    const ending = endingOf(className);
    const lines = text.replace(/\n$/, '').split('\n');
    return (
      <div className="prose-code">
        <CodeBar language={className ? ending : null} text={lines.join('\n')} />
        <pre>
          {linesOf(lines, `x.${ending}`).map((tokens, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a block's lines are drawn in order, never reordered
            <div key={index}>
              <Tokens tokens={tokens} />
              {'\n'}
            </div>
          ))}
        </pre>
      </div>
    );
  },
  table: ({ children }) => (
    <div className="prose-table">
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => <span className="prose-quiet">{alt ? `[${alt}]` : '[image]'}</span>,
};

/** The Markdown read as GitHub writes it (tables, task lists, struck text); one list, so a part isn't read again for
 *  a list made anew. */
const plugins = [remarkGfm];

/** One run of Markdown drawn as the page's elements. It is read again only when its text changes. */
const Parsed = memo(function Parsed({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={plugins} components={parts} skipHtml>
      {text}
    </ReactMarkdown>
  );
});

/**
 * An agent's reply as it wrote it, in Markdown: headings, emphasis, lists (task lists too), quotes, code in its
 * language's colours, tables and links. It is drawn as the page's own elements, never as HTML from the reply, so what
 * the agent writes can't run or reach anything. A reply still being written (`streaming`) is drawn in parts, so each
 * piece that arrives has only its last part read again (`proseParts`).
 */
export const Prose = memo(function Prose({
  text,
  agent,
  streaming,
}: {
  text: string;
  agent?: string;
  streaming?: boolean;
}) {
  return (
    <Speaker.Provider value={agent ?? null}>
      <div className="prose">
        {streaming ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a part keeps its place as the reply grows after it
          proseParts(text).map((part, at) => <Parsed text={part} key={at} />)
        ) : (
          <Parsed text={text} />
        )}
      </div>
    </Speaker.Provider>
  );
});
