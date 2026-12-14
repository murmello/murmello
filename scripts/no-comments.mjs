import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

const allowed =
  /^(\/\/\/\s*<reference\b|\/\/\s*(biome-ignore|@ts-|eslint|prettier-ignore)|\/\*\s*(@vite-ignore|#__PURE__|@__PURE__|webpack|eslint|biome-ignore|@ts-|@jsx|istanbul|c8 )|.*(SPDX-|@license|@preserve))/;

function scriptComments(file, text) {
  const result = parseSync(file, text);
  if (result.errors.length) throw new Error(`${file} could not be read: ${result.errors[0].message}`);
  return result.comments.map((each) => ({ pos: each.start, end: each.end }));
}

function cssComments(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") {
      i++;
      while (i < text.length && text[i] !== c && text[i] !== '\n') {
        if (text[i] === '\\') i++;
        i++;
      }
      i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      found.push({ pos: i, end: end < 0 ? text.length : end + 2 });
      i = end < 0 ? text.length : end + 2;
    } else if (text.slice(i, i + 4).toLowerCase() === 'url(' && !/[\w-]/.test(text[i - 1] ?? '')) {
      let j = i + 4;
      while (/\s/.test(text[j] ?? '')) j++;
      if (text[j] === '"' || text[j] === "'") {
        i = j;
      } else {
        while (j < text.length && text[j] !== ')') {
          if (text[j] === '\\') j++;
          j++;
        }
        i = j + 1;
      }
    } else i++;
  }
  return found;
}

function swiftComments(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('"""', i)) {
      const end = text.indexOf('"""', i + 3);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"' && text[i] !== '\n') {
        if (text[i] === '\\') i++;
        i++;
      }
      i++;
    } else if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      found.push({ pos: i, end: end < 0 ? text.length : end });
      i = end < 0 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (depth && j < text.length) {
        if (text.startsWith('/*', j)) {
          depth++;
          j += 2;
        } else if (text.startsWith('*/', j)) {
          depth--;
          j += 2;
        } else j++;
      }
      found.push({ pos: i, end: j });
      i = j;
    } else i++;
  }
  return found;
}

function hashComments(text, shell) {
  const found = [];
  let offset = 0;
  text.split('\n').forEach((line, index) => {
    if (!(shell && index === 0 && line.startsWith('#!'))) {
      let quote = null;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quote) {
          if (c === '\\' && quote === '"') i++;
          else if (c === quote) quote = null;
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
          found.push({ pos: offset + i, end: offset + line.length });
          break;
        }
      }
    }
    offset += line.length + 1;
  });
  return found;
}

function markupComments(text) {
  const found = [];
  let at = text.indexOf('<!--');
  while (at >= 0) {
    const end = text.indexOf('-->', at + 4);
    found.push({ pos: at, end: end < 0 ? text.length : end + 3 });
    at = end < 0 ? -1 : text.indexOf('<!--', end + 3);
  }
  return found;
}

function commentsIn(file, text) {
  const ext = path.extname(file);
  if (['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) return scriptComments(file, text);
  if (ext === '.css') return cssComments(text);
  if (ext === '.swift' || ext === '.m' || ext === '.h') return swiftComments(text);
  if (ext === '.sh') return hashComments(text, true);
  if (ext === '.yml' || ext === '.yaml') return hashComments(text, false);
  if (ext === '.html' || ext === '.svg') return markupComments(text);
  return [];
}

const files = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((file) => file && !file.startsWith('contract/'));

const found = [];
for (const file of files) {
  const text = readFileSync(path.join(root, file), 'utf8');
  for (const comment of commentsIn(file, text)) {
    const body = text.slice(comment.pos, comment.end);
    if (allowed.test(body)) continue;
    const line = text.slice(0, comment.pos).split('\n').length;
    found.push(`${file}:${line}: ${body.split('\n')[0].slice(0, 80)}`);
  }
}

if (found.length) {
  console.error(`Comments are not kept in the code. Take ${found.length === 1 ? 'this one' : 'these'} out:`);
  for (const each of found) console.error(`  ${each}`);
  process.exit(1);
}
