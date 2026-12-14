import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { placeBy, showAsPopover } from '../lib/place.ts';
import { toast } from '../lib/toast.tsx';
import { type AgentFiles, folderOf, pathProblem, textBytes, WRITE_LIMIT } from '../model/files.ts';
import type { Session } from '../model/files-model.ts';
import { errorWords } from '../model/words.ts';

export const changedWords =
  'The file changed since you began editing it, so it wasn’t saved over. What you wrote is still here: copy it, then Cancel to read the file as it is now.';

export function writeRefusal(problem: unknown): string {
  const code = (problem as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code) return errorWords(code);
  return problem instanceof Error && problem.message ? problem.message : 'That couldn’t be written. Try again.';
}

export function listed(session: Session, path: string): boolean {
  const parent = folderOf(path);
  const name = parent ? path.slice(parent.length + 1) : path;
  return session.tree.folders.get(parent)?.entries.some((each) => each.name === name) ?? false;
}

export const hereOf = (session: Session) => (session.selected ? folderOf(session.selected) : '');

export function NewThing({
  kind,
  session,
  files,
  made,
}: {
  kind: 'file' | 'folder';
  session: Session;
  files: AgentFiles;
  made: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const from = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const title = kind === 'file' ? 'New file' : 'New folder';
  const problem = pathProblem(path, (each) => listed(session, each));

  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setOpen(false);
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && from.current) placeBy(node, from.current);
  }, [open]);

  const begin = (tool: HTMLElement) => {
    from.current = tool;
    const here = hereOf(session);
    setPath(here ? `${here}/` : '');
    setOpen(!open);
  };
  const submit = () => {
    if (problem || busy) return;
    setBusy(true);
    const asked = kind === 'file' ? files.write(path, new Uint8Array()) : files.makeFolder(path);
    asked
      .then(
        () => {
          setOpen(false);
          made(path);
        },
        (refused) => toast(writeRefusal(refused), 6000),
      )
      .finally(() => setBusy(false));
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <>
      <IconButton
        icon={kind === 'file' ? 'newfile' : 'newfolder'}
        label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => begin(event.currentTarget)}
      />
      <div
        className="menu picks naming"
        ref={panel}
        role="dialog"
        aria-label={title}
        popover="auto"
        hidden={!open}
        onKeyDown={key}
      >
        {open ? (
          <div className="rename">
            <label htmlFor={id}>{title}</label>
            <div className="field sm">
              <Icon name={kind === 'file' ? 'newfile' : 'newfolder'} size="sm" />
              <input
                id={id}
                type="text"
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={path}
                placeholder={kind === 'file' ? 'notes.md' : 'drafts'}
                aria-invalid={Boolean(path && problem)}
                onChange={(event) => setPath(event.target.value)}
              />
            </div>
            <small role="status">
              {path && problem
                ? problem
                : kind === 'file'
                  ? 'An empty file, opened for you to write in.'
                  : 'A folder in one that is there already.'}
            </small>
            <div className="foot">
              <Button kind="quiet" small onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button kind="pri" small disabled={Boolean(problem) || busy} onClick={submit}>
                {kind === 'file' ? 'Make file' : 'Make folder'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

export type Editing = {
  agent: string;
  path: string;
  base: { text: string; size: number | undefined; modified: Date };
  text: string;
};

export function editProblem(read: {
  text: string;
  size?: number | undefined;
  modified?: Date | undefined;
}): string | null {
  if (!read.modified) return 'It has no modified time to save it against, so it can’t be edited here.';
  if (textBytes(read.text, read) === null) return 'Its line breaks or its encoding wouldn’t survive being edited here.';
  return null;
}

export function EditView({
  editing,
  files,
  change,
  done,
}: {
  editing: Editing;
  files: AgentFiles;
  change: (text: string) => void;
  done: (saved: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const changed = editing.text !== editing.base.text;
  const save = () => {
    const bytes = textBytes(editing.text, editing.base);
    if (!bytes || busy || !changed) return;
    if (bytes.length > WRITE_LIMIT) {
      toast('That’s over 20 MB, the most a file saved here can be.', 6000);
      return;
    }
    setBusy(true);
    files.write(editing.path, bytes, editing.base.modified).then(
      () => {
        toast(`Saved ${editing.path}`);
        done(true);
      },
      (refused) => {
        setBusy(false);
        const code = (refused as { code?: unknown } | null)?.code;
        toast(code === 'files_changed' ? changedWords : writeRefusal(refused), 8000);
      },
    );
  };
  return (
    <div className="fedit">
      <textarea
        aria-label={`Editing ${editing.path}`}
        value={editing.text}
        spellCheck={false}
        // biome-ignore lint/a11y/noAutofocus: the editor opened on purpose: the keyboard goes where its typing goes
        autoFocus
        readOnly={busy}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
            event.preventDefault();
            save();
          } else if (event.key === 'Escape' && !changed) {
            event.preventDefault();
            done(false);
          }
        }}
      />
      <div className="foot">
        <small>{changed ? 'Not saved yet' : 'No changes'}</small>
        <span className="grow" />
        <Button kind="quiet" small onClick={() => done(false)}>
          Cancel
        </Button>
        <Button kind="pri" small disabled={busy || !changed} keys={shortcut('S')} onClick={save}>
          Save
        </Button>
      </div>
    </div>
  );
}
