/** Files' code coloured and Markdown rendered, as the Swift app's (SyntaxTokens, MarkdownBlocks): by the file's
 *  extension, a line at a time, a block comment carried to the next line; Markdown as its blocks, each block's own words
 *  read for their inline marks. Nothing here makes HTML: what is drawn is drawn as text. */

export type TokenKind = 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'function' | 'type';
export interface Token {
  text: string;
  kind: TokenKind;
}

/** The languages it knows, by the comments and strings they write: `//` and `/* *\/` comments; `#` comments; JSON. */
export type Language = 'c-like' | 'hash' | 'json' | 'plain';

const words = (list: string) => new Set(list.split(' '));
const C_LIKE_EXTENSIONS = words(
  'ts tsx mts cts js jsx mjs cjs swift go rs c h cc cpp cxx hpp m mm java kt kts cs css scss less dart php scala groovy gradle proto zig jsonc vue svelte',
);
const HASH_EXTENSIONS = words('py rb sh bash zsh fish yaml yml toml r pl conf ini env cfg tf nix ex exs');
const HASH_NAMES = words('dockerfile makefile gemfile rakefile procfile brewfile .env');
const C_LIKE_KEYWORDS = words(
  'import export from as default async await function return const let var if else for while do switch case break continue new class extends implements interface type enum public private protected static readonly this super null undefined true false try catch finally throw throws typeof instanceof in of void yield delete func struct protocol extension guard defer self Self nil init deinit rethrows inout where some any package fn mut pub use mod impl trait match loop crate go chan range select fallthrough final override abstract fun val object when is namespace using declare keyof',
);
const HASH_KEYWORDS = words(
  'def class return if elif else for while in import from as with try except finally raise lambda pass break continue None True False and or not is yield async await global nonlocal assert del end do module require then fi done esac function export local true false null yes no unless elsif',
);
const JSON_KEYWORDS = words('true false null');
/** Lower-case type names coloured as types after a `:` (TypeScript's and Swift's built-ins). */
const BUILTIN_TYPES = words('number string boolean void any unknown never bigint object symbol');

export function languageOf(path: string): Language {
  const name = (path.split('/').pop() ?? '').toLowerCase();
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : '';
  if (HASH_NAMES.has(name) || name.startsWith('dockerfile')) return 'hash';
  if (extension === 'json') return 'json';
  if (C_LIKE_EXTENSIONS.has(extension)) return 'c-like';
  if (HASH_EXTENSIONS.has(extension)) return 'hash';
  return 'plain';
}

export const isMarkdown = (path: string) => /\.(md|markdown|mdown|mkd)$/i.test(path);

const letter = (c: string | undefined) => c !== undefined && /\p{L}/u.test(c);
const digit = (c: string | undefined) => c !== undefined && /\p{N}/u.test(c);
const upper = (c: string | undefined) => c !== undefined && c !== c.toLowerCase() && c === c.toUpperCase();

/** What carries from one line to the next: whether a block comment is still open. */
export interface Carried {
  inComment: boolean;
}

/** One line in `language`, carrying `carried` on. */
export function tokensOf(text: string, language: Language, carried: Carried): Token[] {
  if (language === 'plain' || !text) return [{ text, kind: 'plain' }];
  const chars = [...text];
  const tokens: Token[] = [];
  const add = (piece: string, kind: TokenKind) => {
    if (!piece) return;
    const last = tokens.at(-1);
    if (kind === 'plain' && last?.kind === 'plain') last.text += piece;
    else tokens.push({ text: piece, kind });
  };
  const starts = (at: number, marker: string) => chars.slice(at, at + marker.length).join('') === marker;
  const span = (from: number, to: number) => chars.slice(from, to).join('');
  let i = 0;
  if (carried.inComment) {
    let end = 0;
    while (end < chars.length && !starts(end, '*/')) end++;
    if (end < chars.length) {
      end += 2;
      carried.inComment = false;
    }
    add(span(0, end), 'comment');
    i = end;
  }
  const keywords = language === 'c-like' ? C_LIKE_KEYWORDS : language === 'hash' ? HASH_KEYWORDS : JSON_KEYWORDS;
  while (i < chars.length) {
    const c = chars[i]!;
    if (language === 'c-like' && starts(i, '//')) {
      add(span(i, chars.length), 'comment');
      break;
    }
    if (language === 'c-like' && starts(i, '/*')) {
      let end = i + 2;
      while (end < chars.length && !starts(end, '*/')) end++;
      if (end < chars.length) end += 2;
      else carried.inComment = true;
      add(span(i, end), 'comment');
      i = end;
      continue;
    }
    if (language === 'hash' && c === '#') {
      add(span(i, chars.length), 'comment');
      break;
    }
    // Strings, to their closing quote or the line's end, escapes kept.
    if (c === '"' || c === "'" || (c === '`' && language === 'c-like')) {
      let end = i + 1;
      while (end < chars.length && chars[end] !== c) end += chars[end] === '\\' ? 2 : 1;
      end = Math.min(end + 1, chars.length);
      add(span(i, end), 'string');
      i = end;
      continue;
    }
    // Numbers: a digit not inside a word.
    if (digit(c) && (i === 0 || !(letter(chars[i - 1]) || chars[i - 1] === '_' || digit(chars[i - 1])))) {
      let end = i;
      while (
        end < chars.length &&
        (letter(chars[end]) || digit(chars[end]) || chars[end] === '.' || chars[end] === '_')
      )
        end++;
      add(span(i, end), 'number');
      i = end;
      continue;
    }
    // Words: keywords, functions (a name before "("), types.
    if (letter(c) || c === '_' || c === '$') {
      let end = i;
      while (
        end < chars.length &&
        (letter(chars[end]) || digit(chars[end]) || chars[end] === '_' || chars[end] === '$')
      )
        end++;
      const word = span(i, end);
      let next = end;
      while (chars[next] === ' ') next++;
      let before = i - 1;
      while (before >= 0 && chars[before] === ' ') before--;
      const following = chars[next],
        previous = before >= 0 ? chars[before] : undefined;
      const kind: TokenKind = keywords.has(word)
        ? 'keyword'
        : language === 'json'
          ? 'plain'
          : following === '('
            ? 'function'
            : language === 'c-like' && upper(word[0]) && following !== '.' && previous !== '.'
              ? 'type'
              : language === 'c-like' && previous === ':' && BUILTIN_TYPES.has(word)
                ? 'type'
                : 'plain';
      add(word, kind);
      i = end;
      continue;
    }
    add(c, 'plain');
    i++;
  }
  return tokens;
}

/** Lines of `path`, coloured, a block comment carried from one to the next. */
export function linesOf(lines: string[], path: string): Token[][] {
  const language = languageOf(path);
  const carried: Carried = { inComment: false };
  return lines.map((line) => tokensOf(line, language, carried));
}

export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'item'; text: string; ordered: number | null }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' };

/** A Markdown file's blocks, each with its inline words left as written. */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [],
    quote: string[] = [],
    code: string[] | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    if (quote.length) blocks.push({ kind: 'quote', text: quote.join(' ') });
    paragraph = [];
    quote = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```') || line.startsWith('~~~')) {
      if (code) {
        blocks.push({ kind: 'code', text: code.join('\n') });
        code = null;
      } else {
        flush();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,6}) (.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]!.trim() });
      continue;
    }
    if (line === '---' || line === '***' || line === '___') {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }
    if (line.startsWith('> ') || line === '>') {
      if (paragraph.length) flush();
      quote.push(line.slice(1).trim());
      continue;
    }
    const bullet = /^[-*+] (.*)$/.exec(line);
    if (bullet) {
      flush();
      blocks.push({ kind: 'item', text: bullet[1]!.trim(), ordered: null });
      continue;
    }
    const numbered = /^(\d+)\. (.*)$/.exec(line);
    if (numbered) {
      flush();
      blocks.push({ kind: 'item', text: numbered[2]!.trim(), ordered: Number(numbered[1]) });
      continue;
    }
    if (quote.length) flush();
    paragraph.push(line);
  }
  if (code) blocks.push({ kind: 'code', text: (code as string[]).join('\n') });
  flush();
  return blocks;
}

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; children: Inline[] }
  | { kind: 'emphasis'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string | null; children: Inline[] };

/** A link an agent wrote opens only on the web, as the window lets a page open one (`https`): anything else is its
 *  words alone. */
export const webLink = (href: string) => (/^https:\/\/[^\s]+$/i.test(href) ? href : null);

/** A block's words with their inline marks: `code`, **strong**, *emphasis* or _emphasis_, and [links](https://…). */
export function inlineOf(text: string): Inline[] {
  const out: Inline[] = [];
  const plain = (piece: string) => {
    if (!piece) return;
    const last = out.at(-1);
    if (last?.kind === 'text') last.text += piece;
    else out.push({ kind: 'text', text: piece });
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const code = /^`([^`]+)`/.exec(rest);
    if (code) {
      out.push({ kind: 'code', text: code[1]! });
      i += code[0].length;
      continue;
    }
    const strong = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest);
    if (strong) {
      out.push({ kind: 'strong', children: inlineOf(strong[2]!) });
      i += strong[0].length;
      continue;
    }
    const emphasis = /^([*_])(?=\S)([\s\S]*?\S)\1(?![*_])/.exec(rest);
    if (emphasis && !(emphasis[1] === '_' && /\w/.test(text[i - 1] ?? ''))) {
      out.push({ kind: 'emphasis', children: inlineOf(emphasis[2]!) });
      i += emphasis[0].length;
      continue;
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (link) {
      out.push({ kind: 'link', href: webLink(link[2]!), children: inlineOf(link[1]!) });
      i += link[0].length;
      continue;
    }
    plain(text[i]!);
    i++;
  }
  return out;
}
