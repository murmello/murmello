import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { Button, cx, Empty, IconButton } from '../kit.tsx';
import { keyOf } from '../lib/keys.ts';
import { usesCommandKey } from '../lib/shell.ts';
import { colourOf, onThemeChange } from '../lib/theme.ts';
import type { TerminalLink } from '../model/source.ts';
import { keepShell, terminalAsked } from '../model/terminal-panes.ts';
import { terminalSettings, xtermOptions } from '../model/terminal-settings.ts';
import type { Agent, TerminalInfo, Workspace } from '../model/types.ts';
import { addToDraft, closeTab, type TabId } from '../model/ui.ts';
import { useSource } from '../world.tsx';
import { useTerminalFiles } from './terminal-files.ts';

export interface Live {
  fit(): void;
  focus(): void;
  write(data: string | Uint8Array): void;
  paste(text: string): void;
  size(): { cols: number; rows: number };
  onData(listener: (text: string) => void): () => void;
  onResize(listener: (cols: number, rows: number) => void): () => void;
  reset(): void;
  dispose(): void;
}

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

export function look() {
  return Object.fromEntries(Object.entries(TONES).map(([name, token]) => [name, colourOf(token)])) as Record<
    keyof typeof TONES,
    string
  >;
}

const ENTER = '\r';
const LINE_FEED = '\n';

const asksForNewLine = (event: KeyboardEvent) =>
  event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing;

const isWithCommand = (event: KeyboardEvent, letter: string) =>
  event.key.toLowerCase() === letter && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;

function isForApp(event: KeyboardEvent, selected: boolean): boolean {
  if (!usesCommandKey()) return false;
  if (keyOf(event, true) !== null) return true;
  if (!event.metaKey || event.key.length !== 1) return false;
  return selected || !isWithCommand(event, 'c');
}

export async function start(host: HTMLElement, written: string): Promise<Live> {
  const [{ Terminal }, { FitAddon }, { Unicode11Addon }, { WebglAddon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/addon-unicode11'),
    import('@xterm/addon-webgl'),
    import('@xterm/xterm/css/xterm.css'),
  ]);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim();
  await document.fonts.load(`12px ${family.split(',')[0] ?? 'monospace'}`).catch(() => undefined);

  const terminal = new Terminal({
    fontFamily: family,
    lineHeight: 1,
    cursorStyle: 'block',
    cursorInactiveStyle: 'outline',
    allowProposedApi: true,
    theme: look(),
    vtExtensions: { kittyKeyboard: true },
    ...xtermOptions(terminalSettings.get()),
  });
  const fitter = new FitAddon();
  terminal.loadAddon(fitter);
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  terminal.open(host);
  let newLineAsked = false;
  terminal.attachCustomKeyEventHandler((event) => {
    if (isForApp(event, terminal.hasSelection())) {
      if (event.type === 'keydown' && isWithCommand(event, 'a')) terminal.selectAll();
      return false;
    }
    newLineAsked = event.type === 'keydown' && asksForNewLine(event);
    if (newLineAsked) {
      queueMicrotask(() => {
        newLineAsked = false;
      });
    }
    return true;
  });
  try {
    const drawn = new WebglAddon();
    drawn.onContextLoss(() => drawn.dispose());
    terminal.loadAddon(drawn);
  } catch {}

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
    fit();
  });

  fitter.fit();
  terminal.write(written);
  return {
    fit,
    focus: () => terminal.focus(),
    write: (data) => terminal.write(data),
    paste: (text) => terminal.paste(text),
    size: () => ({ cols: terminal.cols, rows: terminal.rows }),
    onData: (listener) => {
      const heard = terminal.onData((text) => listener(newLineAsked && text === ENTER ? LINE_FEED : text));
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

const RETRY_FIRST = 400;
const RETRY_LONGEST = 3000;
const QUIET_TRIES = 3;
const MOST_TRIES = 40;

export function useReopening(
  setOpening: Dispatch<SetStateAction<number>>,
  setEnded: Dispatch<SetStateAction<string | null>>,
) {
  const tries = useRef(0);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const opened = useCallback(() => {
    tries.current = 0;
    setEnded(null);
  }, [setEnded]);
  const closed = useCallback(
    (why: string, lost: boolean) => {
      window.clearTimeout(timer.current);
      if (!lost || tries.current >= MOST_TRIES) {
        setEnded(why);
        return;
      }
      if (tries.current >= QUIET_TRIES) setEnded(why);
      const wait = Math.min(RETRY_LONGEST, RETRY_FIRST * 2 ** tries.current);
      tries.current += 1;
      timer.current = window.setTimeout(() => setOpening((count) => count + 1), wait);
    },
    [setOpening, setEnded],
  );
  const openAgain = useCallback(() => {
    window.clearTimeout(timer.current);
    tries.current = 0;
    setOpening((count) => count + 1);
  }, [setOpening]);
  return { opened, closed, openAgain };
}

export function tie(
  live: Live,
  link: TerminalLink,
  heard: { opened: () => void; closed: (why: string, lost: boolean) => void },
  again = false,
): () => void {
  let first = true;
  const stops = [
    link.onOutput((bytes) => {
      if (first) {
        first = false;
        if (again) live.reset();
        heard.opened();
      }
      live.write(bytes);
    }),
    link.onClose(heard.closed),
    live.onData((text) => link.send(text)),
    live.onResize((cols, rows) => link.resize(cols, rows)),
  ];
  return () => {
    for (const stop of stops) stop();
    link.close();
  };
}

function Screen({ agent, terminal, showing }: { agent: Agent; terminal: TerminalInfo; showing: boolean }) {
  const source = useSource();
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const untie = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [opening, setOpening] = useState(0);
  const reopening = useReopening(setOpening, setEnded);
  const written = useRef('');
  const { over, takes } = useTerminalFiles(agent, live);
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: tied again only when the screen is opened again
  useEffect(() => {
    const made = live.current;
    if (!opening || !made || !source.connectTerminal) return;
    untie.current = tie(
      made,
      source.connectTerminal(agent.id, terminal.id, made.size()),
      reopening,
      tied.current++ > 0,
    );
    return () => {
      untie.current?.();
      untie.current = null;
    };
  }, [opening]);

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
      <div className={cx('thost', over && 'over')} ref={host} {...takes} />
      {ended !== null && (
        <div className="tnote" role="status">
          <p>{ended}</p>
          <Button kind="sec" small onClick={reopening.openAgain}>
            Open again
          </Button>
        </div>
      )}
    </>
  );
}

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
            <Screen agent={agent} terminal={terminal} showing={showing} key={terminal.id} />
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
