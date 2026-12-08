import { Fragment, type ReactNode } from 'react';
import { keyed } from '../lib/keyed.ts';
import { blocksOf, type Inline, inlineOf, type Token } from '../model/syntax.ts';

/** A line of code, each token in its colour. */
export function Tokens({ tokens }: { tokens: Token[] }) {
  return (
    <>
      {keyed(tokens, (token) => `${token.kind}:${token.text}`).map(({ item: token, key }) =>
        token.kind === 'plain' ? (
          <Fragment key={key}>{token.text}</Fragment>
        ) : (
          <span className={`tk ${token.kind}`} key={key}>
            {token.text}
          </span>
        ),
      )}
    </>
  );
}

function Words({ parts }: { parts: Inline[] }): ReactNode {
  return keyed(parts, (part) => JSON.stringify(part)).map(({ item: part, key: at }) => {
    if (part.kind === 'text') return <Fragment key={at}>{part.text}</Fragment>;
    if (part.kind === 'code') return <code key={at}>{part.text}</code>;
    if (part.kind === 'strong')
      return (
        <strong key={at}>
          <Words parts={part.children} />
        </strong>
      );
    if (part.kind === 'emphasis')
      return (
        <em key={at}>
          <Words parts={part.children} />
        </em>
      );
    // An agent wrote it: a link opens in the person's browser, and only on the web.
    return part.href ? (
      <a href={part.href} target="_blank" rel="noopener noreferrer" key={at}>
        <Words parts={part.children} />
      </a>
    ) : (
      <Fragment key={at}>
        <Words parts={part.children} />
      </Fragment>
    );
  });
}

/** A Markdown file rendered: headings, paragraphs, lists, code, quotes and rules, as the Swift app's preview drew them.
 *  Nothing is drawn as HTML: what the file says is text. */
export function Markdown({ text, label }: { text: string; label: string }) {
  return (
    <div className="md-view" role="document" aria-label={label}>
      {keyed(blocksOf(text), (block) => JSON.stringify(block)).map(({ item: block, key: at }) => {
        if (block.kind === 'heading') {
          const Heading = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[block.level - 1]!;
          return (
            <Heading key={at}>
              <Words parts={inlineOf(block.text)} />
            </Heading>
          );
        }
        if (block.kind === 'paragraph')
          return (
            <p key={at}>
              <Words parts={inlineOf(block.text)} />
            </p>
          );
        if (block.kind === 'item') {
          return (
            <div className="md-item" key={at}>
              <span className="mark">{block.ordered === null ? '' : `${block.ordered}.`}</span>
              <span>
                <Words parts={inlineOf(block.text)} />
              </span>
            </div>
          );
        }
        if (block.kind === 'code') return <pre key={at}>{block.text}</pre>;
        if (block.kind === 'quote')
          return (
            <blockquote key={at}>
              <Words parts={inlineOf(block.text)} />
            </blockquote>
          );
        return <hr key={at} />;
      })}
    </div>
  );
}
