import { useCallback, useEffect, useState } from 'react';
import { changesOf } from '../engine/changes.ts';
import { agentPath, call, EngineError } from '../engine/client.ts';
import { type Json, object } from '../engine/json.ts';
import { Button, cx, Empty, Icon } from '../kit.tsx';
import type { ChangedFile } from '../model/types.ts';

const AGAIN = 10_000;
const LONG = 2000;

function File({ file, first }: { file: ChangedFile; first: boolean }) {
  const [open, setOpen] = useState(first);
  const [all, setAll] = useState(false);
  const shown = all ? file.lines : file.lines.slice(0, LONG);
  return (
    <section className={cx('fx', open && !file.cut && 'open')}>
      <div className="fh">
        <button
          type="button"
          className="ft"
          aria-expanded={open && !file.cut}
          disabled={file.cut === true}
          onClick={() => setOpen(!open)}
        >
          <Icon name="right" size="sm" className="chev" />
          <span className="clip mono">{file.path}</span>
          <span className="grow" />
          {file.cut ? <small>Too large to show</small> : null}
          <b className="add">+{file.added}</b>
          {file.removed ? <b className="del">&minus;{file.removed}</b> : null}
        </button>
      </div>
      {open && !file.cut ? (
        <section className="fd diff" aria-label={`Changes in ${file.path}`}>
          {shown.map((line, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines in order: a line's place is what it is
            <div className={cx('dl', line.kind !== 'same' && line.kind)} key={at}>
              <span className="n">{line.n}</span>
              <span className="sign">{line.kind === 'plus' ? '+' : line.kind === 'minus' ? '−' : ' '}</span>
              <span>{line.text || ' '}</span>
            </div>
          ))}
          {shown.length < file.lines.length ? (
            <div className="waits">
              <Button kind="sec" small onClick={() => setAll(true)}>
                Show all {file.lines.length.toLocaleString('en-US')} lines
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

export function WatchedChanges({ agent }: { agent: string }) {
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const read = useCallback(async () => {
    try {
      const said = (await call('GET', agentPath(agent, '/git/changes?repository=.'))) as Json;
      setFiles(changesOf(object(said, 'changes')));
      setProblem(null);
    } catch (error) {
      const code = error instanceof EngineError ? error.code : '';
      setProblem(code === 'not_a_repository' ? 'Its folder isn’t in a git repository.' : 'They couldn’t be read now.');
    }
  }, [agent]);
  useEffect(() => {
    void read();
    const timer = window.setInterval(() => void read(), AGAIN);
    return () => window.clearInterval(timer);
  }, [read]);

  if (!files?.length)
    return (
      <Empty icon="changes" title={problem ? 'No changes to show' : files ? 'No changes yet' : 'Reading the changes…'}>
        {problem ?? (files ? 'What the session edits shows up here, file by file.' : '')}
      </Empty>
    );
  return (
    <div className="flist wrap">
      {files.map((file, at) => (
        <File file={file} first={at === 0} key={file.path} />
      ))}
    </div>
  );
}
