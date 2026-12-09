// An agent's files as its Files tab reads and says them: the answers of the engine's `…/files…` routes read
// leniently, the tree read folder by folder, Find a file's rows, every word the tab says, and the tab's state.
// Looking never wakes an agent: every request is a GET. No page code here.

// MARK: what the server answers

export type Version = { id: string; reason: string; savedAt?: Date };
/** Where an answer's files came from: `live`, `version` (asleep, archived, ended, a Mac offline), `empty`, or a later server's kind. */
export type Source = { kind: string; version?: Version };
export type Entry = { name: string; kind: string; size?: number; modified?: Date };
export type Listing = { source: Source; path: string; total: number; next?: string; entries: Entry[] };
export type Match = { path: string; kind: string; size?: number; modified?: Date };
export type SearchResult = {
  source: Source;
  query: string;
  total: number;
  next?: string;
  partial: boolean;
  matches: Match[];
};
export type PreviewContent =
  | { kind: 'text'; contentType: string; text: string }
  | { kind: 'image'; contentType: string; width?: number; height?: number; data: string }
  | { kind: 'none'; contentType?: string; why?: string }
  | { kind: 'unknown'; name: string };
export type Preview = { source: Source; path: string; size?: number; modified?: Date; content: PreviewContent };
type JSON = Record<string, unknown>;
const record = (value: unknown): JSON =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JSON) : {};
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
/** A whole number, as a number or as its digits. */
const whole = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : undefined;
  return typeof value === 'string' && /^-?\d{1,15}$/.test(value) ? Number(value) : undefined;
};
const flag = (value: unknown): boolean => value === true || value === 'true' || value === 1;
const date = (value: unknown): Date | undefined => {
  if (typeof value !== 'string') return undefined;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? undefined : at;
};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const optional = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });

export function version(json: unknown): Version | undefined {
  const object = record(json),
    id = text(object.id);
  if (!id) return undefined;
  return { id, reason: text(object.reason) ?? '', ...optional('savedAt', date(object.savedAt)) };
}
/** An answer's `source`; absent or unreadable is an unknown source, never a failure. */
export function source(json: unknown): Source {
  const kind = text(record(json).kind) ?? '';
  return kind === 'version' ? { kind, ...optional('version', version(json)) } : { kind };
}
/** One entry; undefined without a name or a kind: it is skipped and the rest of the list kept. */
function entry(json: unknown): Entry | undefined {
  const object = record(json),
    name = text(object.name),
    kind = text(object.kind);
  if (!name || kind === undefined) return undefined;
  return { name, kind, ...optional('size', whole(object.size)), ...optional('modified', date(object.modified)) };
}
const kept = <T>(values: (T | undefined)[]): T[] => values.filter((value): value is T => value !== undefined);

export function listing(json: unknown): Listing {
  const object = record(json),
    entries = kept(list(object.entries).map(entry));
  return {
    source: source(object.source),
    path: text(object.path) ?? '',
    total: whole(object.total) ?? entries.length,
    ...optional('next', text(object.next)),
    entries,
  };
}
export function searchResult(json: unknown): SearchResult {
  const object = record(json);
  const matches = kept(
    list(object.matches).map((each): Match | undefined => {
      const match = record(each),
        path = text(match.path);
      return path
        ? {
            path,
            kind: text(match.kind) ?? 'file',
            ...optional('size', whole(match.size)),
            ...optional('modified', date(match.modified)),
          }
        : undefined;
    }),
  );
  return {
    source: source(object.source),
    query: text(object.query) ?? '',
    total: whole(object.total) ?? matches.length,
    ...optional('next', text(object.next)),
    partial: flag(object.partial),
    matches,
  };
}
export function preview(json: unknown): Preview {
  const object = record(json),
    inner = record(object.preview),
    type = text(inner.contentType);
  const kind = text(inner.kind) ?? '';
  const content: PreviewContent =
    kind === 'text'
      ? typeof inner.text === 'string'
        ? { kind: 'text', contentType: type ?? 'text/plain', text: inner.text }
        : { kind: 'none', ...optional('contentType', type) }
      : kind === 'image'
        ? {
            kind: 'image',
            contentType: type ?? 'image',
            ...optional('width', whole(inner.width)),
            ...optional('height', whole(inner.height)),
            data: text(inner.data) ?? '',
          }
        : kind === 'none'
          ? { kind: 'none', ...optional('contentType', type), ...optional('why', text(inner.why)) }
          : { kind: 'unknown', name: kind };
  return {
    source: source(object.source),
    path: text(object.path) ?? '',
    ...optional('size', whole(object.size)),
    ...optional('modified', date(object.modified)),
    content,
  };
}
/** The page size the tree and Find a file read (the server's own default and maximum). */
export const pageSize = 500;

// MARK: the tree

export type RowKind = 'folder' | 'file' | 'image' | 'link' | 'other' | 'more';
/** One row the tree draws: a folder, a file, or the "Showing 500 of 12,431 · Show more" row under a folder with more pages. */
export type Row = {
  id: string;
  path: string;
  name: string;
  depth: number;
  kind: RowKind;
  open?: boolean;
  shown?: number;
  total?: number;
  size?: number;
  modified?: Date;
};

export const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'ico', 'heic', 'heif']);
/** Whether a file's name is an image the preview shows, by its extension (SVG is text, previewed as code). */
export function isImage(name: string): boolean {
  const last = name.split('/').pop() ?? '',
    dot = last.lastIndexOf('.');
  return dot > 0 && imageExtensions.has(last.slice(dot + 1).toLowerCase());
}
const rowKind = (kind: string, name: string): RowKind =>
  kind === 'folder'
    ? 'folder'
    : kind === 'link'
      ? 'link'
      : kind === 'file'
        ? isImage(name)
          ? 'image'
          : 'file'
        : 'other';

type Folder = { entries: Entry[]; total: number; next?: string };
/** The browse tree: folders read as they open, a page of 500 at a time; rows flattened in the server's order. */
export class Tree {
  readonly folders = new Map<string, Folder>();
  readonly open = new Set<string>();
  readonly loading = new Set<string>();

  /** A page arrived: the first page of a folder replaces what it had, a page read with a cursor is appended. */
  received(page: Listing, appended: boolean) {
    this.loading.delete(page.path);
    const before = this.folders.get(page.path);
    this.folders.set(page.path, {
      entries: appended && before ? [...before.entries, ...page.entries] : page.entries,
      total: page.total,
      ...optional('next', page.next),
    });
  }
  reading(path: string) {
    this.loading.add(path);
  }
  failed(path: string) {
    this.loading.delete(path);
  }
  /** Opens or closes a folder; true when it must be read now (opened, never read, not being read). The top can't be toggled. */
  toggle(path: string): boolean {
    if (!path) return false;
    if (this.open.delete(path)) return false;
    this.open.add(path);
    return !this.folders.has(path) && !this.loading.has(path);
  }
  /** A folder that is gone: closed and forgotten, with every folder under it. */
  forget(path: string) {
    for (const known of [this.folders, this.open, this.loading])
      for (const each of [...known.keys()]) if (each === path || each.startsWith(`${path}/`)) known.delete(each);
  }
  /** Whether a folder's own folder still lists it as one (the top always is). */
  listed(path: string): boolean {
    if (!path) return true;
    const cut = path.lastIndexOf('/');
    const name = path.slice(cut + 1);
    return (
      this.folders
        .get(cut < 0 ? '' : path.slice(0, cut))
        ?.entries.some((each) => each.name === name && each.kind === 'folder') === true
    );
  }
  /** The cursor for a folder's next page, when it has one and isn't being read. */
  nextPage(path: string): string | undefined {
    return this.loading.has(path) ? undefined : this.folders.get(path)?.next;
  }
  /** The rows to draw: the top's entries first, each open folder's under it. */
  get rows(): Row[] {
    const rows: Row[] = [];
    const walk = (path: string, depth: number) => {
      const folder = this.folders.get(path);
      if (!folder) return;
      for (const each of folder.entries) {
        const child = join(path, each.name),
          open = each.kind === 'folder' && this.open.has(child);
        rows.push({
          id: child,
          path: child,
          name: each.name,
          depth,
          kind: rowKind(each.kind, each.name),
          ...(each.kind === 'folder' ? { open } : {}),
          ...optional('size', each.size),
          ...optional('modified', each.modified),
        });
        if (open) walk(child, depth + 1);
      }
      if (folder.next !== undefined)
        rows.push({
          id: join(path, '<more>'),
          path,
          name: '',
          depth,
          kind: 'more',
          shown: folder.entries.length,
          total: folder.total,
        });
    };
    walk('', 0);
    return rows;
  }
}

/** The search's rows: each match as a row with its whole path. */
export const searchRows = (result: SearchResult): Row[] =>
  result.matches.map((match) => ({
    id: match.path,
    path: match.path,
    name: match.path,
    depth: 0,
    kind: rowKind(match.kind, match.path),
    ...optional('size', match.size),
    ...optional('modified', match.modified),
  }));

// MARK: words

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const grouped = (value: number) => String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const words = {
  findPlaceholder: 'Find a file',
  emptyTitle: 'No files yet',
  emptyBody: 'This agent’s folder is empty. Files appear here as it works.',
  noPreview: 'No preview',
  /** Opening the file in the computer's own viewer, and what is said while a copy of it comes from its machine. */
  view: 'Open in Quick Look',
  viewThis: 'Open this file in Quick Look',
  stopBringing: 'Stop',
  bringing: (part: number) => `Bringing it here… ${Math.round(part * 100)}%`,
  failedTitle: 'Couldn’t read its files',
  deletedTitle: 'Its files were deleted',
  tryAgain: 'Try again',
  showMore: 'Show more',
  noMatches: 'No file or folder has that in its name.',

  /** "Showing 500 of 12,431. Refine with search." when a page shows fewer than there are; undefined when it shows them all. */
  showing(shown: number, total: number, partial = false): string | undefined {
    return shown < total || partial
      ? `Showing ${grouped(shown)} of ${partial ? 'more than ' : ''}${grouped(total)}. Refine with search.`
      : undefined;
  },
  /** A folder that has more than its loaded rows: "Showing 500 of 12,431". */
  folderMore(shown: number, total: number): string {
    return `Showing ${grouped(shown)} of ${grouped(total)}`;
  },
  /** "2.1 KB", "212 KB", "18.4 MB", "30 B" (1,024 to the next unit, a decimal under 100); "" when not known. */
  size(bytes: number | undefined): string {
    if (bytes === undefined || bytes < 0) return '';
    if (bytes < 100) return `${bytes} B`;
    let value = bytes / 1024,
      unit = 'KB';
    for (const next of ['MB', 'GB', 'TB'])
      if (value >= 1024) {
        value /= 1024;
        unit = next;
      }
    return `${value < 100 ? value.toFixed(1) : value.toFixed(0)} ${unit}`;
  },
  /** "now", "2 min", "1 h", "Oct 2", "Oct 2024": when a row last changed; "" when not known. */
  age(at: Date | undefined, now: Date): string {
    if (!at) return '';
    const seconds = (now.getTime() - at.getTime()) / 1000;
    if (seconds < 60) return 'now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`;
    return at.getFullYear() === now.getFullYear()
      ? `${months[at.getMonth()]} ${at.getDate()}`
      : `${months[at.getMonth()]} ${at.getFullYear()}`;
  },
  /** The preview's line: "2.1 KB · changed 2 min ago". */
  previewMeta(size: number | undefined, modified: Date | undefined, now: Date): string {
    const parts = [words.size(size)].filter(Boolean);
    if (modified) {
      const age = words.age(modified, now);
      parts.push(
        age === 'now'
          ? 'changed just now'
          : now.getTime() - modified.getTime() < 86400_000
            ? `changed ${age} ago`
            : `changed ${age}`,
      );
    }
    return parts.join(' · ');
  },
  /** An image's line: "1600 × 838 · 212 KB". */
  imageMeta(width: number | undefined, height: number | undefined, size: number | undefined): string {
    return [width !== undefined && height !== undefined ? `${width} × ${height}` : '', words.size(size)]
      .filter(Boolean)
      .join(' · ');
  },
  /** Why there's no preview: too large says so, binary says nothing more, an unknown kind nothing. */
  noPreviewDetail(content: PreviewContent): string | undefined {
    return content.kind === 'none' && content.why === 'too-large'
      ? 'It’s over 2 MB, too large to preview here.'
      : undefined;
  },
  /** The line beside a preview's path: an image's pixels and size, else its size and when it changed. */
  previewLine(read: Preview, now: Date): string {
    return read.content.kind === 'image'
      ? words.imageMeta(read.content.width, read.content.height, read.size)
      : words.previewMeta(read.size, read.modified, now);
  },
  /** A tree row's size column: a file's size, nothing for a folder. */
  sizeColumn(row: Row): string {
    return row.kind === 'folder' || row.kind === 'more' ? '' : words.size(row.size);
  },
};

// MARK: the tab's state

export interface Reading {
  browse(path: string, cursor?: string, limit?: number): Promise<Listing>;
  search(query: string, cursor?: string): Promise<SearchResult>;
  preview(path: string): Promise<Preview>;
}
/** Something read for the panel: not asked yet, being read, read, or refused (the server's code). */
export type Load<T> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'loaded'; value: T }
  | { state: 'failed'; code: string };
const idle = { state: 'idle' } as const,
  loading = { state: 'loading' } as const;
const codeOf = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code ? code : 'files_unavailable';
};
const settle = async <T>(work: () => Promise<T>): Promise<{ value: T } | { code: string }> => {
  try {
    return { value: await work() };
  } catch (error) {
    return { code: codeOf(error) };
  }
};
const loaded = <T>(answer: { value: T } | { code: string }): Load<T> =>
  'value' in answer ? { state: 'loaded', value: answer.value } : { state: 'failed', code: answer.code };
/** The codes that say the thing asked for is not there, where any other says only that it couldn't be read. */
const gone = new Set(['file_not_found', 'files_not_a_folder', 'files_not_a_file']);
/** Whether two reads of a file show the same thing. */
const samePreview = (a: Preview, b: Preview): boolean =>
  a.path === b.path &&
  a.size === b.size &&
  a.modified?.getTime() === b.modified?.getTime() &&
  a.source.kind === b.source.kind &&
  a.source.version?.id === b.source.version?.id &&
  JSON.stringify(a.content) === JSON.stringify(b.content);

export class Session {
  /** Find a file waits this long after the last keystroke. */
  static readonly searchDelay = 250;

  tree = new Tree();
  /** The top folder's read: what the whole panel waits for (loading, empty, refused). */
  root: Load<Source> = idle;
  selected: string | undefined;
  preview: Load<Preview> = idle;
  query = '';
  results: Load<SearchResult> = idle;
  /** A refusal that didn't empty the panel (a folder that couldn't be read): its code, said once. */
  notice: string | undefined;
  /** What the panel's files come from (the latest answer's source). */
  source: Source | undefined;

  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by each preview asked, so a slower earlier answer never replaces a later one. */
  private asked = 0;
  /** The top folder's latest read, for what waits on it. */
  private opening: Promise<void> = Promise.resolve();
  /** The read of everything again that is under way, and whether it was asked for again meanwhile. */
  private again: Promise<string | undefined> | undefined;
  private againAsked = false;

  constructor(
    readonly reader: Reading,
    private readonly delay = Session.searchDelay,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private told() {
    for (const listener of [...this.listeners]) listener();
  }
  /** The panel closed: nothing waits to search. */
  stop() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** The tab opened (or Try again): the top folder is read. */
  load(): Promise<void> {
    this.opening = this.readTop();
    return this.opening;
  }
  private async readTop() {
    this.tree = new Tree();
    this.tree.reading('');
    this.root = loading;
    this.selected = undefined;
    this.preview = idle;
    this.asked += 1;
    this.told();
    const first = await settle(() => this.reader.browse('', undefined, pageSize));
    if ('value' in first) {
      this.tree.received(first.value, false);
      this.source = first.value.source;
      this.root = { state: 'loaded', value: first.value.source };
    } else {
      this.tree.failed('');
      this.root = { state: 'failed', code: first.code };
    }
    this.told();
  }
  /** A folder clicked: opened (read the first time) or closed. */
  async toggle(path: string) {
    const read = this.tree.toggle(path);
    this.told();
    if (!read) return;
    this.tree.reading(path);
    const answer = await settle(() => this.reader.browse(path, undefined, pageSize));
    if ('value' in answer) {
      this.tree.received(answer.value, false);
      this.source = answer.value.source;
    } else {
      this.tree.failed(path);
      this.tree.toggle(path);
      this.notice = answer.code;
    }
    this.told();
  }
  /**
   * Something written in `folder` (a file, a folder in it): the folders down to it opened, each read again where it
   * wasn't read yet and `folder` itself always, and `select`, a file, shown.
   */
  async wrote(folder: string, select?: string) {
    const parts = folder ? folder.split('/') : [];
    const chain = ['', ...parts.map((_, at) => parts.slice(0, at + 1).join('/'))];
    for (const path of chain) if (path) this.tree.open.add(path);
    for (const path of chain) {
      if (path !== folder && this.tree.folders.has(path)) continue;
      this.tree.reading(path);
      this.told();
      const answer = await settle(() => this.reader.browse(path, undefined, pageSize));
      if (!('value' in answer)) {
        this.tree.failed(path);
        this.notice = answer.code;
        break;
      }
      this.tree.received(answer.value, false);
      this.source = answer.value.source;
      if (!path) this.root = { state: 'loaded', value: answer.value.source };
    }
    this.told();
    if (select !== undefined) await this.select(select);
  }
  /** A file asked to be shown from outside the tab (a path in the conversation, a changed file): once the top folder
   *  is read, the folders down to it open, its own is read again, and the file is shown. What else is open stays. */
  async reveal(path: string) {
    let opening: Promise<void>;
    do {
      opening = this.opening;
      await opening;
    } while (opening !== this.opening);
    if (this.root.state !== 'loaded') return;
    const cut = path.lastIndexOf('/');
    await this.wrote(cut < 0 ? '' : path.slice(0, cut), path);
  }
  /**
   * Everything shown is read again where it stands: the top folder and each open one (as many pages as were shown),
   * the file that is open, and what Find a file found. Nothing closes but a folder that is gone, and a read that fails
   * leaves what was there. The answer is the code the top folder's read was refused with, when it was. A read asked
   * for while one is under way is followed by another, so the answer is always of a read begun after the ask.
   */
  refresh(): Promise<string | undefined> {
    if (this.again) {
      this.againAsked = true;
      return this.again;
    }
    const whole = (async () => {
      try {
        let refused: string | undefined;
        do {
          this.againAsked = false;
          refused = await this.readAgain();
        } while (this.againAsked);
        return refused;
      } finally {
        this.again = undefined;
      }
    })();
    this.again = whole;
    return whole;
  }
  private async readAgain(): Promise<string | undefined> {
    if (this.root.state !== 'loaded') {
      await (this.root.state === 'loading' ? this.opening : this.load());
      return this.root.state === 'failed' ? this.root.code : undefined;
    }
    const tree = this.tree;
    // Outermost first, so a folder's own listing is in before the folders in it are judged by it.
    const paths = ['', ...[...tree.open].filter((path) => tree.folders.has(path)).sort()];
    const [answers] = await Promise.all([
      Promise.all(paths.map((path) => this.pages(path, tree.folders.get(path)?.entries.length ?? 0))),
      this.previewAgain(),
      this.searchAgain(),
    ]);
    if (tree !== this.tree) return undefined;
    let refused: string | undefined;
    paths.forEach((path, at) => {
      const answer = answers[at];
      if (!answer) return;
      if ('value' in answer) {
        tree.folders.set(path, answer.value);
        if (!path) this.source = answer.source;
      } else if (!path) refused = answer.code;
      else if (gone.has(answer.code)) tree.forget(path);
    });
    for (const path of paths) if (!tree.listed(path)) tree.forget(path);
    this.told();
    return refused;
  }
  /** A folder's pages from the first, until as many entries are read as were shown. */
  private async pages(path: string, shown: number): Promise<{ value: Folder; source: Source } | { code: string }> {
    const first = await settle(() => this.reader.browse(path, undefined, pageSize));
    if (!('value' in first)) return first;
    let { entries, next } = first.value;
    while (next !== undefined && entries.length < shown) {
      const cursor = next;
      const more = await settle(() => this.reader.browse(path, cursor, pageSize));
      if (!('value' in more)) break;
      entries = [...entries, ...more.value.entries];
      next = more.value.next;
    }
    return { value: { entries, total: first.value.total, ...optional('next', next) }, source: first.value.source };
  }
  /** The open file read again without emptying its view: kept as it is when it reads the same, and when it couldn't be
   *  read for any reason but its being gone. */
  private async previewAgain() {
    const path = this.selected;
    if (path === undefined) return;
    const ask = ++this.asked;
    const answer = await settle(() => this.reader.preview(path));
    if (ask !== this.asked) return;
    const shown = this.preview.state === 'loaded' ? this.preview.value : undefined;
    if ('value' in answer ? shown && samePreview(shown, answer.value) : shown && !gone.has(answer.code)) return;
    this.preview = loaded(answer);
    this.told();
  }
  /** What Find a file found, found again without emptying its rows; a search that fails leaves them. */
  private async searchAgain() {
    const wanted = this.query.trim().slice(0, 200);
    if (!wanted || this.results.state !== 'loaded') return;
    const answer = await settle(() => this.reader.search(wanted));
    if (!('value' in answer) || this.query.trim().slice(0, 200) !== wanted) return;
    this.results = loaded(answer);
    this.told();
  }
  /** A folder's next page. */
  async more(path: string) {
    const cursor = this.tree.nextPage(path);
    if (cursor === undefined) return;
    this.tree.reading(path);
    this.told();
    const answer = await settle(() => this.reader.browse(path, cursor, pageSize));
    if ('value' in answer) {
      this.tree.received(answer.value, true);
      this.source = answer.value.source;
    } else {
      this.tree.failed(path);
      this.notice = answer.code;
    }
    this.told();
  }
  /** Whether `path` is a folder the tree or the search knows. */
  isFolder(path: string): boolean {
    if (this.tree.folders.has(path)) return true;
    const cut = path.lastIndexOf('/'),
      parent = cut < 0 ? '' : path.slice(0, cut),
      name = path.slice(cut + 1);
    if (this.tree.folders.get(parent)?.entries.some((each) => each.name === name && each.kind === 'folder'))
      return true;
    return (
      this.results.state === 'loaded' &&
      this.results.value.matches.some((match) => match.path === path && match.kind === 'folder')
    );
  }
  /** A file clicked: its preview is read. A folder is never previewed. */
  async select(path: string) {
    if (this.isFolder(path)) return;
    this.selected = path;
    const ask = ++this.asked;
    this.preview = loading;
    this.told();
    const answer = await settle(() => this.reader.preview(path));
    if (ask !== this.asked) return;
    this.preview = loaded(answer);
    this.told();
  }
  /** The file is closed: the tree has the tab again. */
  deselect() {
    this.selected = undefined;
    this.preview = idle;
    this.asked += 1;
    this.told();
  }
  /** Find a file's text changed: searched once typing pauses for the delay; empty clears it. */
  type(written: string) {
    this.query = written;
    this.stop();
    if (!written.trim()) {
      this.results = idle;
      this.told();
      return;
    }
    this.told();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.searchNow();
    }, this.delay);
  }
  /** Searches for the current text now (at most the 200 characters the server takes). */
  async searchNow() {
    const wanted = this.query.trim().slice(0, 200);
    if (!wanted) {
      this.results = idle;
      this.told();
      return;
    }
    this.results = loading;
    this.told();
    const answer = await settle(() => this.reader.search(wanted));
    if (this.query.trim().slice(0, 200) !== wanted) return;
    this.results = loaded(answer);
    if ('value' in answer) this.source = answer.value.source;
    this.told();
  }
  get searching() {
    return this.query.trim() !== '';
  }
  /** The tab's empty state ("No files yet"): read, and nothing there to browse (never while a search shows). */
  get isEmpty() {
    return this.root.state === 'loaded' && !this.searching && this.tree.rows.length === 0;
  }
}
