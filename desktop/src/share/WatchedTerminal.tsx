import { useEffect, useRef, useState } from 'react';
import { agentPath, type EngineSocket, socket } from '../engine/client.ts';
import { Empty } from '../kit.tsx';
import { onThemeChange } from '../lib/theme.ts';
import { AGENT_TERMINAL } from '../model/agent-terminal.ts';
import { look } from '../utility/TerminalPane.tsx';

const LARGEST = 14;
const SMALLEST = 5;
const AGAIN = 1500;

export interface Screen {
  write(data: Uint8Array): void;
  size(cols: number, rows: number): void;
  reset(): void;
  dispose(): void;
}

export async function drawScreen(host: HTMLElement): Promise<Screen> {
  const [{ Terminal }, { Unicode11Addon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-unicode11'),
    import('@xterm/xterm/css/xterm.css'),
  ]);
  const fontFamily = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim();
  await document.fonts.load(`12px ${fontFamily.split(',')[0] ?? 'monospace'}`).catch(() => undefined);
  const terminal = new Terminal({
    fontFamily,
    fontSize: LARGEST,
    lineHeight: 1,
    disableStdin: true,
    cursorInactiveStyle: 'outline',
    allowProposedApi: true,
    scrollback: 5000,
    theme: look(),
  });
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  terminal.open(host);
  const fit = () => {
    const screen = host.querySelector<HTMLElement>('.xterm-screen');
    const room = host.clientWidth;
    if (!screen?.offsetWidth || !room) return;
    const cell = screen.offsetWidth / terminal.cols / (terminal.options.fontSize ?? LARGEST);
    const fits = Math.floor((room / (terminal.cols * cell)) * 4) / 4;
    terminal.options.fontSize = Math.max(SMALLEST, Math.min(LARGEST, fits));
  };
  const resized = new ResizeObserver(fit);
  resized.observe(host);
  const settled = onThemeChange(() => {
    terminal.options.theme = look();
  });
  return {
    write: (data) => terminal.write(data),
    size: (cols, rows) => {
      terminal.resize(cols, rows);
      requestAnimationFrame(fit);
    },
    reset: () => terminal.reset(),
    dispose: () => {
      resized.disconnect();
      settled();
      terminal.dispose();
    },
  };
}

function sizeIn(data: unknown): { cols: number; rows: number } | 'exit' | null {
  try {
    const said = JSON.parse(String(data)) as { type?: unknown; cols?: unknown; rows?: unknown };
    if (said.type === 'exit') return 'exit';
    if (said.type !== 'size' || typeof said.cols !== 'number' || typeof said.rows !== 'number') return null;
    return { cols: said.cols, rows: said.rows };
  } catch {
    return null;
  }
}

export function WatchedTerminal({ agent, name, over }: { agent: string; name: string; over: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const place = host.current;
    if (!place) return;
    let over = false;
    let screen: Screen | undefined;
    let link: EngineSocket | null = null;
    let soon: number | undefined;
    const open = () => {
      if (over || !screen) return;
      const shown = screen;
      let first = true;
      let ended = false;
      link = socket(agentPath(agent, `/terminals/${AGENT_TERMINAL}`));
      if (!link) {
        soon = window.setTimeout(open, AGAIN);
        return;
      }
      link.binaryType = 'arraybuffer';
      link.onmessage = ({ data }) => {
        if (over) return;
        if (first) {
          first = false;
          shown.reset();
          setNote(null);
        }
        if (data instanceof ArrayBuffer) return shown.write(new Uint8Array(data));
        const said = sizeIn(data);
        if (said === 'exit') {
          ended = true;
          setNote('The session ended.');
        } else if (said) shown.size(said.cols, said.rows);
      };
      link.onclose = () => {
        if (over || ended) return;
        setNote('Waiting for the terminal…');
        soon = window.setTimeout(open, AGAIN);
      };
    };
    drawScreen(place).then(
      (made) => {
        if (over) return made.dispose();
        screen = made;
        open();
      },
      () => setFailed(true),
    );
    return () => {
      over = true;
      window.clearTimeout(soon);
      link?.close();
      screen?.dispose();
    };
  }, [agent]);

  if (failed)
    return (
      <Empty icon="terminal" title="The terminal couldn’t be drawn">
        Reload this page to try again.
      </Empty>
    );
  return (
    <section className="tscreen runtime watched" aria-label={`${name}’s terminal, to watch`}>
      <div className="thost" ref={host} />
      {note && !over ? (
        <div className="tnote" role="status">
          <p>{note}</p>
        </div>
      ) : null}
    </section>
  );
}
