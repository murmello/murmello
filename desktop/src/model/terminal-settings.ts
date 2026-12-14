import { createStore } from './store.ts';

export interface TerminalSettings {
  fontSize: number;
  cursorBlink: boolean;
  optionAsAlt: boolean;
  scrollbackMB: number;
}

export const FONT = { least: 9, most: 32 } as const;
export const SCROLLBACKS = [5, 10, 25, 50, 100] as const;
export const DEFAULT_TERMINAL: TerminalSettings = {
  fontSize: 13,
  cursorBlink: true,
  optionAsAlt: false,
  scrollbackMB: 10,
};

const LINE_BYTES = 12 * 120;
export const scrollbackLines = (megabytes: number) => Math.round((megabytes * 1_000_000) / LINE_BYTES);

export const xtermOptions = (settings: TerminalSettings) => ({
  fontSize: settings.fontSize,
  cursorBlink: settings.cursorBlink,
  macOptionIsMeta: settings.optionAsAlt,
  scrollback: scrollbackLines(settings.scrollbackMB),
});

const KEY = 'murmello.terminal.1';

export function terminalFrom(value: unknown): TerminalSettings {
  const kept = (value ?? {}) as Record<string, unknown>;
  const size =
    typeof kept.fontSize === 'number' && Number.isFinite(kept.fontSize)
      ? Math.round(Math.min(FONT.most, Math.max(FONT.least, kept.fontSize)))
      : DEFAULT_TERMINAL.fontSize;
  return {
    fontSize: size,
    cursorBlink: typeof kept.cursorBlink === 'boolean' ? kept.cursorBlink : DEFAULT_TERMINAL.cursorBlink,
    optionAsAlt: typeof kept.optionAsAlt === 'boolean' ? kept.optionAsAlt : DEFAULT_TERMINAL.optionAsAlt,
    scrollbackMB: (SCROLLBACKS as readonly unknown[]).includes(kept.scrollbackMB)
      ? (kept.scrollbackMB as number)
      : DEFAULT_TERMINAL.scrollbackMB,
  };
}

function read(): TerminalSettings {
  try {
    return terminalFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_TERMINAL;
  }
}

export const terminalSettings = createStore<TerminalSettings>(read());

export function setTerminal(change: Partial<TerminalSettings>): void {
  terminalSettings.set((now) => terminalFrom({ ...now, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(terminalSettings.get()));
  } catch {}
}

export const restoreTerminal = () => terminalSettings.set(read());
