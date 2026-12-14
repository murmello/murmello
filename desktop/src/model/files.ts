import type { Reading } from './files-model.ts';

export interface AgentFiles extends Reading {
  write(path: string, bytes: Uint8Array, replaces?: Date): Promise<{ size: number; modified?: Date }>;
  makeFolder(path: string): Promise<void>;
}

export const WRITE_LIMIT = 20 * 1024 * 1024;

export function pathProblem(path: string, taken: (path: string) => boolean): string | null {
  if (!path || path.endsWith('/')) return 'It needs a name.';
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return 'A name can’t be empty, “.” or “..”.';
  if (parts.includes('.git')) return 'Nothing can be put in .git.';
  if (new TextEncoder().encode(path).length > 4096) return 'That path is too long.';
  if (taken(path)) return 'Something there already has that name.';
  return null;
}

export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export function textBytes(edited: string, read: { text: string; size?: number | undefined }): Uint8Array | null {
  const encoder = new TextEncoder();
  const plain = encoder.encode(read.text).length;
  const marked = read.size !== undefined && plain + 3 === read.size && !read.text.startsWith('\uFEFF');
  if (read.size !== undefined && plain !== read.size && !marked) return null;
  const windows = (read.text.match(/\r\n/g) ?? []).length,
    unix = (read.text.match(/(?<!\r)\n/g) ?? []).length;
  if (/\r(?!\n)/.test(read.text) || (windows && unix)) return null;
  const breaks = windows ? edited.replace(/\r?\n/g, '\r\n') : edited;
  return encoder.encode(marked ? `\uFEFF${breaks}` : breaks);
}
