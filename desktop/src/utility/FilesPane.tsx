import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { capture } from '../lib/pointer.ts';
import { toast } from '../lib/toast.tsx';
import { type AgentFiles, folderOf } from '../model/files.ts';
import { type Row, Session, searchRows, words } from '../model/files-model.ts';
import { filesView, setTreeShare, TREE, treeShare } from '../model/files-view.ts';
import { isSvg, pictureUrl } from '../model/pictures.ts';
import { revealed, takeRevealed } from '../model/reveal.ts';
import { useStore } from '../model/store.ts';
import { isMarkdown, linesOf } from '../model/syntax.ts';
import type { Agent } from '../model/types.ts';
import { addToDraft, type TabId } from '../model/ui.ts';
import { errorWords } from '../model/words.ts';
import { useSource } from '../world.tsx';
import { EditorMenu } from './EditorMenu.tsx';
import { type Editing, EditView, editProblem, NewThing } from './FilesWrite.tsx';
import { Markdown, Tokens } from './Markdown.tsx';
import { Reload } from './Reload.tsx';

/** How many lines are drawn at once; more as the end comes into sight, so a long file opens at once. */
const PIECE = 1000;

/** The tab's session: read when the tab opens, drawn again whenever it says something changed. */
function useFiles(files: AgentFiles): Session {
  const session = useMemo(() => new Session(files), [files]);
  const [, told] = useReducer((count: number) => count + 1, 0);
  useEffect(() => session.subscribe(told), [session]);
  useEffect(() => {
    void session.load();
    return () => session.stop();
  }, [session]);
  return session;
}

/** How many of `total` lines to draw, and the mark to put after them that draws more once it is in sight. */
function useShown(total: number, start: unknown) {
  const [shown, setShown] = useState(PIECE);
  const end = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: starts again from the first piece whenever what is shown starts over
  useEffect(() => setShown(PIECE), [start]);
  useEffect(() => {
    const node = end.current;
    if (!node || shown >= total || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (seen.some((each) => each.isIntersecting)) setShown((count) => count + PIECE);
      },
      { rootMargin: '600px' },
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, [shown, total]);
  return { shown, more: shown < total ? <div ref={end} aria-hidden="true" /> : null };
}

/** Rows while a tree is read: six, by depth and width. */
function Skeleton() {
  const rows: [number, number][] = [
    [0, 40],
    [1, 55],
    [1, 35],
    [2, 60],
    [2, 48],
    [0, 30],
  ];
  return (
    <>
      {rows.map(([depth, share], at) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows
          key={at}
          className="skel"
          aria-hidden="true"
          style={{ paddingLeft: 9 + depth * 16 }}
        >
          <i style={{ width: 14 }} />
          <i style={{ width: `${share}%` }} />
        </li>
      ))}
    </>
  );
}

/** One row of the tree: a folder, opened or closed; a file, read under the tree; or a folder's "Showing 500 of
 *  12,431 · Show more". Tab stops at one row of the tree (`stop`); the arrows move among them as in any tree: Up and
 *  Down by a row, Right opens a folder or steps into it, Left closes it or steps out to the folder it is in, Home and
 *  End to the ends. */
function RowView({
  row,
  session,
  flat,
  now,
  stop,
  stopAt,
}: {
  row: Row;
  session: Session;
  flat: boolean;
  now: Date;
  stop: boolean;
  stopAt: (row: string) => void;
}) {
  if (row.kind === 'more') {
    return (
      <li className="more" style={{ paddingLeft: 9 + row.depth * 16 + 21 }}>
        <span>{words.folderMore(row.shown ?? 0, row.total ?? 0)}</span>
        <Button kind="quiet" small onClick={() => void session.more(row.path)}>
          {words.showMore}
        </Button>
      </li>
    );
  }
  const folder = row.kind === 'folder';
  const on = !folder && session.selected === row.path;
  const level = row.depth + 1;
  const keys = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const rows = [
      ...(event.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []),
    ];
    const here = rows.indexOf(event.currentTarget);
    const levelOf = (each: HTMLElement | undefined) => Number(each?.getAttribute('aria-level'));
    let to: HTMLElement | undefined;
    if (event.key === 'ArrowDown') to = rows[here + 1];
    else if (event.key === 'ArrowUp') to = rows[here - 1];
    else if (event.key === 'Home') to = rows[0];
    else if (event.key === 'End') to = rows.at(-1);
    else if (event.key === 'ArrowRight') {
      if (!folder) return;
      if (!row.open) void session.toggle(row.path);
      else if (levelOf(rows[here + 1]) === level + 1) to = rows[here + 1];
    } else if (event.key === 'ArrowLeft') {
      if (folder && row.open) void session.toggle(row.path);
      else to = rows.slice(0, Math.max(here, 0)).findLast((each) => levelOf(each) === level - 1);
    } else return;
    event.preventDefault();
    to?.focus();
  };
  return (
    <li role="none">
      <button
        type="button"
        role="treeitem"
        className={cx('f', on && 'on')}
        style={{ paddingLeft: 9 + row.depth * 16 }}
        aria-level={level}
        aria-expanded={folder ? row.open === true : undefined}
        aria-selected={on}
        tabIndex={stop ? 0 : -1}
        onFocus={() => stopAt(row.id)}
        onKeyDown={keys}
        onClick={() => void (folder ? session.toggle(row.path) : session.select(row.path))}
      >
        {folder ? <Icon name={row.open ? 'down' : 'right'} size="sm" /> : <i className="tw" />}
        <Icon name={folder ? 'folder' : 'file'} size="sm" />
        <span className={cx('clip', flat && 'mono')}>{row.name}</span>
        <span className="sz">{words.sizeColumn(row)}</span>
        <span className="age">{words.age(row.modified, now)}</span>
      </button>
    </li>
  );
}

/** The tree: Find a file's matches with "Showing 500 of 12,431", or the folder, read as its folders open. */
function TreeView({ session, now }: { session: Session; now: Date }) {
  const said = (text: string) => <li className="none">{text}</li>;
  // The row Tab stops at: the one the keys were last on, else the file that is open, else the first.
  const [last, stopAt] = useState<string | null>(null);
  const found = session.searching && session.results.state === 'loaded' ? session.results.value : null;
  const rows = found
    ? searchRows(found)
    : session.searching || session.root.state !== 'loaded'
      ? []
      : session.tree.rows;
  const among = (id: string | null | undefined) => rows.find((row) => row.kind !== 'more' && row.id === id)?.id;
  const stop = among(last) ?? among(session.selected) ?? rows.find((row) => row.kind !== 'more')?.id;
  const drawn = rows.map((row) => (
    <RowView
      key={row.id}
      row={row}
      session={session}
      flat={found !== null}
      now={now}
      stop={row.id === stop}
      stopAt={stopAt}
    />
  ));
  let body: ReactNode;
  if (session.searching) {
    const results = session.results;
    if (results.state === 'loaded') {
      const banner = words.showing(results.value.matches.length, results.value.total, results.value.partial);
      body = results.value.matches.length ? (
        <>
          {drawn}
          {banner ? said(banner) : null}
        </>
      ) : (
        said(words.noMatches)
      );
    } else body = results.state === 'failed' ? said(errorWords(results.code)) : <Skeleton />;
  } else body = session.root.state === 'loaded' ? drawn : <Skeleton />;
  return (
    <ul
      className="files tree"
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a tree drawn as a list, its items list items
      role="tree"
      aria-label="The agent's folder"
      aria-busy={session.root.state === 'loading' || undefined}
    >
      {body}
    </ul>
  );
}

/** A pane's sentence in place of what it couldn't show. */
const Said = ({ text }: { text: string }) => (
  <div className="diff reads">
    <p className="said">{text}</p>
  </div>
);

/** What the file's view needs to edit the file it reads: the file being edited, and how to begin, change and end
 *  that. */
type Editor = {
  files: AgentFiles;
  editing: Editing | null;
  begin: (editing: Editing) => void;
  change: (text: string) => void;
  done: (saved: boolean) => void;
};

/** The file being read: its head (its path, its size and age, what can be done with it), then its text with its
 *  lines numbered (or being edited), its picture, or why there is no preview. A drawing (an SVG) is shown as its
 *  picture first, and as its code when asked. */
function FileView({ agent, session, now, editor }: { agent: Agent; session: Session; now: Date; editor: Editor }) {
  const source = useSource();
  const path = session.selected ?? '';
  const read = session.preview;
  // The file in the computer's own viewer. One on another machine is brought here first: how much of it is here is
  // kept by its path, so another file picked meanwhile doesn't show it as its own. Pressed again, the bringing stops.
  const [arriving, setArriving] = useState<{ path: string; part: number } | null>(null);
  const bringing = arriving?.path === path ? arriving.part : null;
  const view = source.viewFile
    ? () => {
        if (bringing !== null) return source.endViewing?.();
        if (agent.machine !== 'this') setArriving({ path, part: 0 });
        const mine = (kept: { path: string; part: number } | null) => kept?.path === path;
        void source
          .viewFile?.(agent.id, path, (part) => setArriving((now) => (mine(now) ? { path, part } : now)))
          .then(
            (said) => {
              if (said) toast(said);
            },
            (problem) => toast(problem instanceof Error ? problem.message : 'It didn’t open.', 6000),
          )
          .finally(() => setArriving((now) => (mine(now) ? null : now)));
      }
    : null;
  const text = read.state === 'loaded' && read.value.content.kind === 'text' ? read.value.content.text : null;
  const editing = editor.editing?.agent === agent.id && editor.editing.path === path ? editor.editing : null;
  const cannot =
    read.state !== 'loaded'
      ? 'It’s still being read.'
      : text === null
        ? 'Only a text file can be edited here.'
        : editProblem({ text, size: read.value.size, modified: read.value.modified });
  const edit = () => {
    if (cannot || text === null || read.state !== 'loaded' || !read.value.modified) return;
    editor.begin({ agent: agent.id, path, base: { text, size: read.value.size, modified: read.value.modified }, text });
  };
  const lines = useMemo(
    () =>
      read.state === 'loaded' && read.value.content.kind === 'text'
        ? read.value.content.text.replace(/\n$/, '').split('\n')
        : [],
    [read],
  );
  const { shown, more } = useShown(lines.length, lines);
  // Its picture, where it is one: read once for each read of the file, since a drawing's is made from its text.
  const picture = useMemo(() => (read.state === 'loaded' ? pictureUrl(read.value) : null), [read]);
  const drawing = picture !== null && isSvg(path);
  // The drawing shown as its code, by its path: the next file opened starts as its picture again.
  const [codeOf, setCodeOf] = useState<string | null>(null);
  const asCode = drawing && codeOf === path;
  // Only the lines shown are coloured, each in the light of those before it.
  const coloured = useMemo(() => linesOf(lines.slice(0, shown), path), [lines, shown, path]);
  let body: ReactNode;
  if (editing) {
    body = <EditView editing={editing} files={editor.files} change={editor.change} done={editor.done} />;
  } else if (read.state === 'loaded') {
    const content = read.value.content;
    if (picture && !asCode) {
      // Only as an `<img>` of its own data (`pictureUrl`): never an address the file chose.
      body = (
        <div className="fimg">
          <img className={cx(drawing && 'vector')} src={picture} alt={path.split('/').pop() ?? path} />
        </div>
      );
    } else if (content.kind === 'text' && isMarkdown(path)) {
      body = <Markdown text={content.text} label={`The file ${path}`} />;
    } else if (content.kind === 'text') {
      body = (
        <div className="diff reads" role="group" aria-label={`The file ${path}`}>
          {coloured.map((tokens, at) => (
            <div
              className="dl"
              // biome-ignore lint/suspicious/noArrayIndexKey: a file's lines in order: a line's place is its number
              key={at}
            >
              <span className="n">{at + 1}</span>
              <span>{lines[at] ? <Tokens tokens={tokens} /> : ' '}</span>
            </div>
          ))}
          {more}
        </div>
      );
    } else {
      body = (
        <Empty
          icon="file"
          title={words.noPreview}
          {...(view
            ? {
                actions: [
                  bringing === null
                    ? { words: words.view, run: view, icon: 'open', kind: 'pri' as const }
                    : { words: words.stopBringing, run: view, icon: 'stop', kind: 'sec' as const },
                ],
              }
            : {})}
        >
          {bringing === null ? words.noPreviewDetail(content) : words.bringing(bringing)}
        </Empty>
      );
    }
  } else
    body =
      read.state === 'failed' ? <Said text={errorWords(read.code)} /> : <div className="diff reads" aria-busy="true" />;
  return (
    <section className="fview" aria-label={path}>
      <div className="dhead">
        <span className="mono clip">{path}</span>
        {read.state === 'loaded' ? <span className="meta">{words.previewLine(read.value, now)}</span> : null}
        <span className="grow" />
        {drawing && !editing ? (
          <IconButton
            small
            icon="eye"
            label={asCode ? 'Show it as a picture' : 'Show its code'}
            on={!asCode}
            aria-pressed={!asCode}
            onClick={() => setCodeOf(asCode ? null : path)}
          />
        ) : null}
        <IconButton
          small
          icon="edit"
          label={cannot && !editing ? cannot : 'Edit this file'}
          on={Boolean(editing)}
          disabled={Boolean(cannot) && !editing}
          {...(editing ? {} : { onClick: edit })}
        />
        <IconButton
          small
          icon="copy"
          label="Copy its path"
          onClick={() =>
            void navigator.clipboard.writeText(path).then(
              () => toast('Copied the path'),
              () => toast('The path couldn’t be copied.'),
            )
          }
        />
        {view ? (
          <IconButton
            small
            icon={bringing === null ? 'open' : 'stop'}
            label={bringing === null ? words.viewThis : `${words.bringing(bringing)}. Press to stop.`}
            on={bringing !== null}
            onClick={view}
          />
        ) : null}
        <EditorMenu agent={agent} file={{ path }} label="Open this file in your editor" watch={path} glyph />
        <IconButton small icon="x" label="Close this file" onClick={() => session.deselect()} />
      </div>
      {body}
    </section>
  );
}

/** Files: the agent's folder as a tree, Find a file, and under the tree the file picked from it, read or edited. The
 *  line between the two is dragged to share the height. Looking never wakes the agent. */
export function FilesPane({ agent, tab }: { agent: Agent; tab: TabId }) {
  const source = useSource();
  const files = useMemo(() => source.files(agent.id), [source, agent.id]);
  const session = useFiles(files);
  // A file asked for from outside the tab is taken once, by the agent's first Files tab (the one the ask brings
  // forward), and shown with the folders down to it open.
  const asked = useStore(revealed, (state) => (tab === 'files' && state?.agent === agent.id ? state : null));
  useEffect(() => {
    if (!asked) return;
    const path = takeRevealed(agent.id);
    if (path !== null) void session.reveal(path);
  }, [asked, session, agent.id]);
  // What a turn wrote is read once it ends: the open folders and the open file, where they stand.
  const working = agent.status === 'working';
  const wasWorking = useRef(working);
  useEffect(() => {
    if (wasWorking.current && !working) void session.refresh();
    wasWorking.current = working;
  }, [working, session]);
  const reload = () =>
    session.refresh().then((refused) => {
      if (refused) throw new Error(errorWords(refused));
    });
  const [editing, setEditing] = useState<Editing | null>(null);
  const editor: Editor = {
    files,
    editing,
    begin: setEditing,
    change: (text) => setEditing((now) => (now ? { ...now, text } : now)),
    done: (saved) => {
      const path = editing?.path;
      setEditing(null);
      if (saved && path !== undefined) void session.wrote(folderOf(path), path);
    },
  };
  /** A new file is there: its folder read again, and the file opened to write in. */
  const madeFile = (path: string) => {
    void session.wrote(folderOf(path), path).then(() => {
      const read = session.preview;
      if (
        session.selected !== path ||
        read.state !== 'loaded' ||
        read.value.content.kind !== 'text' ||
        !read.value.modified
      )
        return;
      setEditing({
        agent: agent.id,
        path,
        base: { text: read.value.content.text, size: read.value.size, modified: read.value.modified },
        text: read.value.content.text,
      });
    });
  };
  const now = new Date();
  const picked = session.selected ?? null;

  // A folder that couldn't be read is said once.
  useEffect(() => {
    if (!session.notice) return;
    toast(errorWords(session.notice));
    session.notice = undefined;
  });

  // The tree's share of the height is a variable on the two's box, written directly while the line between them is
  // dragged, and kept when it is let go.
  const share = useStore(filesView, (view) => view.tree);
  const split = useRef<HTMLDivElement>(null);
  // The picked file's row stays in sight as the tree gives the file its room.
  // biome-ignore lint/correctness/useExhaustiveDependencies: brought into sight each time another file is picked
  useEffect(() => {
    split.current?.querySelector<HTMLElement>('.tree .f.on')?.scrollIntoView?.({ block: 'nearest' });
  }, [picked]);
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const node = split.current;
    if (!node || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const box = node.getBoundingClientRect();
    let wanted = share;
    capture(handle, event.pointerId);
    node.classList.add('sharing');
    const moved = (move: globalThis.PointerEvent) => {
      wanted = treeShare((move.clientY - box.top) / box.height);
      node.style.setProperty('--tree', String(wanted));
    };
    const done = () => {
      handle.removeEventListener('pointermove', moved);
      handle.removeEventListener('pointerup', done);
      handle.removeEventListener('pointercancel', done);
      node.classList.remove('sharing');
      setTreeShare(wanted);
    };
    handle.addEventListener('pointermove', moved);
    handle.addEventListener('pointerup', done);
    handle.addEventListener('pointercancel', done);
  };
  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' ? -0.04 : event.key === 'ArrowDown' ? 0.04 : 0;
    if (!step) return;
    event.preventDefault();
    setTreeShare(share + step);
  };

  const failed = session.root.state === 'failed' ? session.root.code : null;
  const name = picked?.split('/').pop() ?? '';

  return (
    <div className="pane p-files" role="tabpanel" aria-label="Files">
      <div className="tbar">
        <div className="field sm finder">
          <Icon name="search" size="sm" />
          <input
            type="text"
            value={session.query}
            placeholder={words.findPlaceholder}
            aria-label={words.findPlaceholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => session.type(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') void session.searchNow();
              else if (event.key === 'Escape' && session.query) {
                event.preventDefault();
                session.type('');
              }
            }}
          />
          {session.query ? (
            <IconButton small icon="x" label="Clear what is typed" onClick={() => session.type('')} />
          ) : null}
        </div>
        <Reload read={reload} />
        <NewThing kind="file" session={session} files={files} made={madeFile} />
        <NewThing kind="folder" session={session} files={files} made={(path) => void session.wrote(folderOf(path))} />
        <IconButton
          icon="at"
          label={
            picked
              ? `Mention ${name} in your reply, for ${agent.name} to read`
              : 'Open a file to mention it in your reply'
          }
          disabled={!picked}
          onClick={() => picked && addToDraft(agent.id, `@${picked} `)}
        />
      </div>
      {failed ? (
        <Empty
          icon="folder"
          title={failed === 'files_deleted' ? words.deletedTitle : words.failedTitle}
          {...(failed === 'files_deleted'
            ? {}
            : { actions: [{ words: words.tryAgain, run: () => void session.load() }] })}
        >
          {errorWords(failed)}
        </Empty>
      ) : session.isEmpty ? (
        <Empty icon="folder" title={words.emptyTitle}>
          {words.emptyBody}
        </Empty>
      ) : (
        <div className={cx('fsplit', picked && 'reading')} ref={split} style={{ '--tree': share } as CSSProperties}>
          <TreeView session={session} now={now} />
          {picked ? (
            <>
              <div
                className="fdrag"
                role="separator"
                aria-orientation="horizontal"
                aria-label="How the tree and the file share the height"
                aria-valuemin={Math.round(TREE.min * 100)}
                aria-valuemax={Math.round(TREE.max * 100)}
                aria-valuenow={Math.round(share * 100)}
                tabIndex={0}
                onPointerDown={drag}
                onDoubleClick={() => setTreeShare(TREE.initial)}
                onKeyDown={nudge}
              />
              <FileView agent={agent} session={session} now={now} editor={editor} />
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
