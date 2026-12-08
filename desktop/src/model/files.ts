import type { Reading } from './files-model.ts';

/** An agent's files as its Files tab reads them, through the engine's routes for them (`…/files…`): a folder a page at
 *  a time, files by name, one shown. The session that drives the tab is `files-model.ts`'s. */
export interface AgentFiles extends Reading {
  /** Writes one of its files while it is awake: a new one, or with `replaces` (the modified time its preview said) in
   *  place of the one read, refused once it changed since. Its size and modified time after. Rejects with the
   *  server's code. */
  write(path: string, bytes: Uint8Array, replaces?: Date): Promise<{ size: number; modified?: Date }>;
  /** Makes a folder among its files while it is awake. Rejects with the server's code. */
  makeFolder(path: string): Promise<void>;
}

/** The most a file written from here may be, as the server takes it (`writeFile`). */
export const WRITE_LIMIT = 20 * 1024 * 1024;

/** Why `path`, relative to the agent's folder, can't be a new file or folder there, or null when it can. `taken` says
 *  whether the folder is known to have something of that name already. */
export function pathProblem(path: string, taken: (path: string) => boolean): string | null {
  if (!path || path.endsWith('/')) return 'It needs a name.';
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return 'A name can’t be empty, “.” or “..”.';
  if (parts.includes('.git')) return 'Nothing can be put in .git.';
  if (new TextEncoder().encode(path).length > 4096) return 'That path is too long.';
  if (taken(path)) return 'Something there already has that name.';
  return null;
}

/** The folder a path is in: '' for one at the top. */
export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/**
 * A text preview, edited, as the file's bytes: with its line breaks as the file had them (a text box gives back only
 * `\n`), and the byte-order mark a strict read of UTF-8 drops. Null when saving it from a text box would change what the
 * person didn't: a text that isn't the whole file, or line breaks of more than one kind.
 */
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
