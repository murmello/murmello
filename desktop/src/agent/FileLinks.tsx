import { type ReactNode, useEffect, useState } from 'react';
import { fileAt, linkedPath, pathIn } from '../model/file-links.ts';
import { PICTURE, pictureOf, showPicture } from '../model/pictures.ts';
import { revealFile } from '../model/reveal.ts';
import { agentIn, useSource, useWorld } from '../world.tsx';

const useWorking = (agent: string | null): boolean =>
  useWorld((world) => (agent ? agentIn(world, agent)?.status === 'working' : false));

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

export function openFile(agent: string, path: string): void {
  if (PICTURE.test(path)) showPicture(agent, path);
  else revealFile(agent, path);
}

export const openWords = (path: string): string => (PICTURE.test(path) ? `Open ${path}` : `Show ${path} in Files`);

export function FileCode({ agent, text, children }: { agent: string | null; text: string; children: ReactNode }) {
  const path = useFile(agent, text);
  if (!agent || !path) return <code>{children}</code>;
  return (
    <button type="button" className="prose-file" data-tip={openWords(path)} onClick={() => openFile(agent, path)}>
      <code>{children}</code>
    </button>
  );
}
