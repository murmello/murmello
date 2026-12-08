import { useEffect, useRef, useState } from 'react';
import { Button, Empty, IconButton } from '../kit.tsx';
import { colourOf, onThemeChange } from '../lib/theme.ts';
import type { TerminalLink } from '../model/source.ts';
import { keepShell, terminalAsked } from '../model/terminal-panes.ts';
import { terminalSettings, xtermOptions } from '../model/terminal-settings.ts';
import type { Agent, TerminalInfo, Workspace } from '../model/types.ts';
import { addToDraft, closeTab, type TabId } from '../model/ui.ts';
import { useSource } from '../world.tsx';

export interface Live {
  fit(): void;
  write(data: string | Uint8Array): void;
  /** Its size in cells, and what the person types into it. */
  size(): { cols: number; rows: number };
  onData(listener: (text: string) => void): () => void;
  onResize(listener: (cols: number, rows: number) => void): () => void;
  /** Empties the screen and what scrolled off it. */
  reset(): void;
  dispose(): void;
}

/** The emulator's colours, by the names it takes them under, and the tokens of the look that hold them (`tokens.css`). */
export const TONES = {
  background: '--term',
  foreground: '--term-fg',
  cursor: '--term-cursor',
  cursorAccent: '--term',
  selectionBackground: '--term-select',
  black: '--term-black',
  red: '--term-red',
  green: '--term-green',
  yellow: '--term-yellow',
  blue: '--term-blue',
  magenta: '--term-magenta',
  cyan: '--term-cyan',
  white: '--term-white',
  brightBlack: '--term-bright-black',
  brightRed: '--term-bright-red',
  brightGreen: '--term-bright-green',
  brightYellow: '--term-bright-yellow',
  brightBlue: '--term-bright-blue',
  brightMagenta: '--term-bright-magenta',
  brightCyan: '--term-bright-cyan',
  brightWhite: '--term-bright-white',
} as const;

/** The terminal's colours as the theme on now draws them: its screen is the panel it sits on, in light or in dark. */
function look() {
  return Object.fromEntries(Object.entries(TONES).map(([name, token]) => [name, colourOf(token)])) as Record<
    keyof typeof TONES,
    string
  >;
}

/** Starts the emulator in `host`, with what the terminal has written so far. The emulator is loaded only now, the
 *  first time a terminal is looked at, and draws on the graphics card when the machine has one to offer. */
export async function start(host: HTMLElement, written: string): Promise<Live> {
  const [{ Terminal }, { FitAddon }, { WebglAddon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/addon-webgl'),
    import('@xterm/xterm/css/xterm.css'),
  ]);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim();
  // The emulator measures a cell once, so the face must be there before it does.
  await document.fonts.load(`12px ${family.split(',')[0] ?? 'monospace'}`).catch(() => undefined);

  // Settings → Terminal, put on now and again whenever it changes. The cursor is a block a cell big, in the look's own
  // colour, and its outline while another part of the window has the keyboard; lines are set as close as a Mac's
  // terminal sets them, since the block fills the line's whole height.
  const terminal = new Terminal({
    fontFamily: family,
    lineHeight: 1,
    cursorStyle: 'block',
    cursorInactiveStyle: 'outline',
    allowProposedApi: false,
    theme: look(),
    ...xtermOptions(terminalSettings.get()),
  });
  const fitter = new FitAddon();
  terminal.loadAddon(fitter);
  terminal.open(host);
  try {
    const drawn = new WebglAddon();
    // A lost graphics context falls back to the emulator's own drawing.
    drawn.onContextLoss(() => drawn.dispose());
    terminal.loadAddon(drawn);
  } catch {
    // No graphics card to draw on: the emulator draws by itself.
  }

  // Fitted at most once a frame, and only while it can be seen: a hidden terminal has no size to fit.
  let frame = 0;
  const fit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (host.offsetParent !== null) fitter.fit();
    });
  };
  const resized = new ResizeObserver(fit);
  resized.observe(host);
  const settled = onThemeChange(() => {
    terminal.options.theme = look();
  });
  let applied = terminalSettings.get();
  const unset = terminalSettings.subscribe(() => {
    const now = terminalSettings.get();
    if (now === applied) return;
    applied = now;
    Object.assign(terminal.options, xtermOptions(now));
    // A new size of type changes how many cells fit.
    fit();
  });

  fitter.fit();
  terminal.write(written);
  return {
    fit,
    write: (data) => terminal.write(data),
    size: () => ({ cols: terminal.cols, rows: terminal.rows }),
    onData: (listener) => {
      const heard = terminal.onData(listener);
      return () => heard.dispose();
    },
    onResize: (listener) => {
      const heard = terminal.onResize((size) => listener(size.cols, size.rows));
      return () => heard.dispose();
    },
    reset: () => terminal.reset(),
    dispose() {
      cancelAnimationFrame(frame);
      resized.disconnect();
      settled();
      unset();
      terminal.dispose();
    },
  };
}

/** Ties a terminal on screen to its live link: its bytes to the screen, what is typed and its size to it. The answer
 *  undoes it all. Tied `again` after its link ended, the screen starts empty: the terminal's holder sends what it last
 *  printed before anything new, which would otherwise show a second time under the first. */
export function tie(live: Live, link: TerminalLink, closed: (why: string) => void, again = false): () => void {
  if (again) live.reset();
  const stops = [
    link.onOutput((bytes) => live.write(bytes)),
    link.onClose(closed),
    live.onData((text) => link.send(text)),
    live.onResize((cols, rows) => link.resize(cols, rows)),
  ];
  return () => {
    for (const stop of stops) stop();
    link.close();
  };
}

function Screen({ agent, terminal, showing }: { agent: string; terminal: TerminalInfo; showing: boolean }) {
  const source = useSource();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const untie = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);
  /** Why its live link ended, while it is ended; a press opens it again. */
  const [ended, setEnded] = useState<string | null>(null);
  const [opening, setOpening] = useState(0);
  /** How much of what the terminal wrote is already on the screen. */
  const written = useRef('');
  /** How many times the screen has been tied to a link: after the first, it starts empty each time. */
  const tied = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the screen opens once with what was written then; the effect below adds what comes after
  useEffect(() => {
    if (!showing || !host.current) return;
    if (live.current) {
      live.current.fit();
      return;
    }
    let left = false;
    const opening = terminal.output;
    start(host.current, opening).then(
      (made) => {
        if (left) return made.dispose();
        live.current = made;
        written.current = opening;
        setOpening((count) => count + 1);
      },
      () => setFailed(true),
    );
    return () => {
      left = true;
    };
  }, [showing]);

  // A source with live terminals: the screen is tied to one, and tied again when the person asks after it ended.
  // biome-ignore lint/correctness/useExhaustiveDependencies: tied again only when the screen is opened again
  useEffect(() => {
    const made = live.current;
    if (!opening || !made || !source.connectTerminal) return;
    setEnded(null);
    untie.current = tie(
      made,
      source.connectTerminal(agent, terminal.id, made.size()),
      (why) => setEnded(why),
      tied.current++ > 0,
    );
    return () => {
      untie.current?.();
      untie.current = null;
    };
  }, [opening]);

  // What the terminal writes after it was opened is added to the screen: only what is new, never the whole again.
  useEffect(() => {
    if (!live.current || !terminal.output.startsWith(written.current)) return;
    live.current.write(terminal.output.slice(written.current.length));
    written.current = terminal.output;
  }, [terminal.output]);

  useEffect(
    () => () => {
      live.current?.dispose();
      live.current = null;
    },
    [],
  );

  return failed ? (
    <Empty icon="terminal" title="The terminal couldn't be loaded">
      Close this tab and open it again.
    </Empty>
  ) : (
    <>
      <div className="thost" ref={host} />
      {ended !== null && (
        <div className="tnote" role="status">
          <p>{ended}</p>
          <Button kind="sec" small onClick={() => setOpening((count) => count + 1)}>
            Open again
          </Button>
        </div>
      )}
    </>
  );
}

/** A Terminal tab: one of the agent's shells (`shell`), a session on its machine of its own, and under it a way to
 *  point the agent at what it shows. Closing the tab ends the shell; a tab without one (a new tab, or the last one open
 *  after its shell ended) opens a new one and keeps it as its own. */
export function TerminalPane({
  agent,
  workspace,
  showing,
  tab,
  shell,
}: {
  agent: Agent;
  workspace: Workspace;
  showing: boolean;
  tab: TabId;
  shell: string | null;
}) {
  const source = useSource();
  const terminal = workspace.terminals.find((each) => each.id === shell);

  // Opened once while the tab has none to show, so a render before the new shell is listed opens no second one.
  const opening = useRef(false);
  useEffect(() => {
    if (shell) {
      opening.current = false;
      return;
    }
    if (!showing || opening.current) return;
    opening.current = true;
    const made = source.newTerminal(agent.id);
    if (made) keepShell(agent.id, tab, made);
  }, [source, agent.id, tab, shell, showing]);

  // A key's ask (`askTerminal`): taken once, by the Terminal tab it is for, even when the key drew it only just now.
  useEffect(() => {
    const take = () => {
      const asked = terminalAsked.get();
      if (!asked || asked.agent !== agent.id || asked.tab !== tab) return;
      terminalAsked.set(() => null);
      if (shell) source.closeTerminal(agent.id, shell);
      closeTab(agent.id, tab);
    };
    take();
    return terminalAsked.subscribe(take);
  }, [source, agent.id, tab, shell]);

  return (
    <div className="pane p-terminal" role="tabpanel" aria-label="Terminal">
      {terminal ? (
        <>
          <div className="tscreen">
            <Screen agent={agent.id} terminal={terminal} showing={showing} key={terminal.id} />
          </div>
          <div className="abar flat">
            <div className="arow">
              <span className="grow" />
              <IconButton
                icon="at"
                label={`Mention ${terminal.name} in your reply, for ${agent.name} to read`}
                onClick={() => addToDraft(agent.id, `@${terminal.id} `)}
              />
            </div>
          </div>
        </>
      ) : (
        <Empty icon="terminal" title="No terminal is open">
          A shell in {agent.place} opens here.
        </Empty>
      )}
    </div>
  );
}
