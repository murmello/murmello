import type { Preview, Reading } from './files-model.ts';
import { createStore } from './store.ts';

/** The files the page draws as pictures, by how their names end. */
export const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

export const isSvg = (path: string): boolean => /\.svg$/i.test(path);

/** A text as base64, its letters as UTF-8. */
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/**
 * A file read, as an address an `<img>` draws: a picture of a type named here as its own data, or an SVG's text as
 * an SVG picture. Null for anything else. Only ever for an `<img>`, which runs no script an SVG holds and loads
 * nothing it names: an SVG is never put in the page itself or in a frame.
 */
export function pictureUrl(read: Preview): string | null {
  const content = read.content;
  if (content.kind === 'image')
    return /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(content.contentType) && /^[A-Za-z0-9+/=]+$/.test(content.data)
      ? `data:${content.contentType};base64,${content.data}`
      : null;
  if (content.kind === 'text' && isSvg(read.path) && /<svg[\s>]/i.test(content.text))
    return `data:image/svg+xml;base64,${base64(content.text)}`;
  return null;
}

/** How long a picture read is given again without reading it: every place that draws it asks at once. */
const KEPT = 3_000;
/** The most pictures kept: each can be a few megabytes. */
const MOST = 40;

const read = new Map<string, { at: number; url: Promise<string | null> }>();

/** One of an agent's files as a picture, by its path from the top of its folder; null where it isn't one, or isn't
 *  there. */
export function pictureOf(files: Reading, agent: string, path: string): Promise<string | null> {
  const key = `${agent}\n${path}`;
  const now = Date.now();
  const kept = read.get(key);
  if (kept && now - kept.at < KEPT) return kept.url;
  const url = files.preview(path).then(pictureUrl, () => null);
  read.delete(key);
  read.set(key, { at: now, url });
  // The oldest read goes first: a map gives its keys in the order they were set.
  for (const old of read.keys()) {
    if (read.size <= MOST) break;
    read.delete(old);
  }
  return url;
}

/** The picture shown big, over the window: one of an agent's files, by its path from the top of its folder. */
export const pictureShown = createStore<{ agent: string; path: string } | null>(null);

export const showPicture = (agent: string, path: string): void => pictureShown.set({ agent, path });

export const closePicture = (): void => pictureShown.set(null);
