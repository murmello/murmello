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

const Speaker = createContext<string | null>(null);

const SHELLS = new Set(['bash', 'sh', 'zsh', 'shell', 'console', 'shellscript']);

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

const endingOf = (className: string | undefined) => /language-([\w+-]+)/.exec(className ?? '')?.[1] ?? 'txt';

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

const plugins = [remarkGfm];

const Parsed = memo(function Parsed({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={plugins} components={parts} skipHtml>
      {text}
    </ReactMarkdown>
  );
});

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
