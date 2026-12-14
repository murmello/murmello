import type { Preview, Reading } from './files-model.ts';
import { createStore } from './store.ts';

export const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

export const isSvg = (path: string): boolean => /\.svg$/i.test(path);

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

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

const KEPT = 3_000;
const MOST = 40;

const read = new Map<string, { at: number; url: Promise<string | null> }>();

export function pictureOf(files: Reading, agent: string, path: string): Promise<string | null> {
  const key = `${agent}\n${path}`;
  const now = Date.now();
  const kept = read.get(key);
  if (kept && now - kept.at < KEPT) return kept.url;
  const url = files.preview(path).then(pictureUrl, () => null);
  read.delete(key);
  read.set(key, { at: now, url });
  for (const old of read.keys()) {
    if (read.size <= MOST) break;
    read.delete(old);
  }
  return url;
}

export const pictureShown = createStore<{ agent: string; path: string } | null>(null);

export const showPicture = (agent: string, path: string): void => pictureShown.set({ agent, path });

export const closePicture = (): void => pictureShown.set(null);
