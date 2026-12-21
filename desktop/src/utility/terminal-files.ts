import { type ClipboardEvent, type DragEvent, type RefObject, useState } from 'react';
import { escapedPath } from '../lib/command.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { namedPicture } from '../model/attached.ts';
import type { Source } from '../model/source.ts';
import type { Agent } from '../model/types.ts';
import { AGENT_DRAG } from '../model/ui.ts';
import { useSource } from '../world.tsx';
import type { Live } from './TerminalPane.tsx';

const THIS_MACHINE = 'this';
const SLOW = 400;
const CONTROL = /\p{Cc}/u;

const keptPath = (file: File) => shell()?.pathOf(file) ?? null;

async function pathThere(source: Source, agent: Agent, file: File): Promise<string> {
  const path =
    (agent.machine === THIS_MACHINE ? keptPath(file) : null) ?? (await source.attach(agent.id, namedPicture(file)));
  if (CONTROL.test(path)) throw new Error(`${file.name} can’t be added: its name has characters a terminal acts on.`);
  return escapedPath(path);
}

const taken = ({ dataTransfer }: DragEvent) =>
  !dataTransfer.types.includes(AGENT_DRAG) &&
  (dataTransfer.types.includes('Files') || dataTransfer.types.includes('text/plain'));

export function useTerminalFiles(agent: Agent, live: RefObject<Live | null>) {
  const source = useSource();
  const [over, setOver] = useState(false);

  const add = async (files: File[]) => {
    const slow = window.setTimeout(
      () => toast(files.length === 1 ? `Adding ${files[0]?.name}…` : `Adding ${files.length} files…`),
      SLOW,
    );
    const paths = await Promise.all(
      files.map((file) =>
        pathThere(source, agent, file).catch((problem: unknown) => {
          toast(problem instanceof Error ? problem.message : `${file.name} couldn’t be added.`);
          return null;
        }),
      ),
    );
    window.clearTimeout(slow);
    const found = paths.filter((path) => path !== null);
    if (found.length) live.current?.paste(`${found.join(' ')} `);
    live.current?.focus();
  };

  return {
    over,
    takes: {
      onDragOver: (event: DragEvent) => {
        if (!taken(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!taken(event)) return;
        event.preventDefault();
        const { files, items } = event.dataTransfer;
        const folder = [...items].some((item) => item.webkitGetAsEntry()?.isDirectory);
        if (folder && agent.machine !== THIS_MACHINE) {
          toast('A folder can’t be added on another machine.');
          return;
        }
        if (files.length) return void add([...files]);
        live.current?.paste(event.dataTransfer.getData('text/plain'));
        live.current?.focus();
      },
      onPasteCapture: (event: ClipboardEvent) => {
        const files = [...event.clipboardData.files];
        const words = event.clipboardData.types.includes('text/plain');
        if (!files.length || (words && !files.some(keptPath))) return;
        event.preventDefault();
        event.stopPropagation();
        void add(files);
      },
    },
  };
}
