import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { cx } from '../kit.tsx';
import { fileAt, linkedPath, pathIn, picturesNamed } from '../model/file-links.ts';
import { PICTURE, pictureOf, showPicture } from '../model/pictures.ts';
import { revealFile } from '../model/reveal.ts';
import { agentIn, useSource, useWorld } from '../world.tsx';

/** Whether an agent is in the middle of a turn: what it names may be written by the time the turn ends. */
const useWorking = (agent: string | null): boolean =>
  useWorld((world) => (agent ? agentIn(world, agent)?.status === 'working' : false));

/**
 * What an agent wrote, as one of its files: the path from the top of its folder once its folder's list says a file
 * is there, else null. Asked when it is first drawn and again when a turn of the agent's ends, which may have written
 * it. `link` reads it as a link's target.
 */
export function useFile(agent: string | null, written: string, link = false): string | null {
  const source = useSource();
  const place = useWorld((world) => (agent ? (agentIn(world, agent)?.place ?? '') : ''));
  const working = useWorking(agent);
  const path = agent ? (link ? linkedPath(written, place) : pathIn(written, place)) : null;
  const [found, setFound] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a turn's end asks again: the file may be there now
  useEffect(() => {
    if (!agent || !path) {
      setFound(null);
      return;
    }
    let current = true;
    void fileAt(source.files(agent), agent, path).then((there) => current && setFound(there ? path : null));
    return () => {
      current = false;
    };
  }, [source, agent, path, working]);
  return found === path ? found : null;
}

/** One of an agent's files as a picture an `<img>` draws, read when first drawn and again when a turn of the agent's
 *  ends, which may have drawn it anew. Null until it is read, and where it is no picture. */
export function usePicture(agent: string, path: string | null): string | null {
  const source = useSource();
  const working = useWorking(agent);
  const [read, setRead] = useState<{ path: string; url: string | null } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a turn's end reads it again: it may have changed
  useEffect(() => {
    if (!path) return;
    let current = true;
    void pictureOf(source.files(agent), agent, path).then((url) => current && setRead({ path, url }));
    return () => {
      current = false;
    };
  }, [source, agent, path, working]);
  return read && read.path === path ? read.url : null;
}

/** Opens one of an agent's files where it reads best: a picture big, over the window; anything else in Files. */
export function openFile(agent: string, path: string): void {
  if (PICTURE.test(path)) showPicture(agent, path);
  else revealFile(agent, path);
}

/** What opening a file does, said where the pointer rests on its name. */
export const openWords = (path: string): string => (PICTURE.test(path) ? `Open ${path}` : `Show ${path} in Files`);

/** A code span in a reply. One that names a file of the agent's is pressed to open it. */
export function FileCode({ agent, text, children }: { agent: string | null; text: string; children: ReactNode }) {
  const path = useFile(agent, text);
  if (!agent || !path) return <code>{children}</code>;
  return (
    <button type="button" className="prose-file" data-tip={openWords(path)} onClick={() => openFile(agent, path)}>
      <code>{children}</code>
    </button>
  );
}

/** One picture a reply names, as it is in the agent's folder now; nothing where it isn't there. Pressed, it opens
 *  big. */
function ReplyPicture({ agent, path }: { agent: string; path: string }) {
  const url = usePicture(agent, path);
  if (!url) return null;
  return (
    <button type="button" className="reply-picture" data-tip={`Open ${path}`} onClick={() => showPicture(agent, path)}>
      <img src={url} alt={path.split('/').at(-1) ?? path} />
    </button>
  );
}

/** The pictures a reply names among the agent's files, shown under it: what it made is seen where it says so. */
export const ReplyPictures = memo(function ReplyPictures({ agent, text }: { agent: string; text: string }) {
  const place = useWorld((world) => agentIn(world, agent)?.place ?? '');
  const paths = useMemo(() => picturesNamed(text, place), [text, place]);
  if (!paths.length) return null;
  return (
    <div className={cx('reply-pictures', paths.length === 1 && 'one')}>
      {paths.map((path) => (
        <ReplyPicture agent={agent} path={path} key={path} />
      ))}
    </div>
  );
});
