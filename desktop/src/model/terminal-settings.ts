import { createStore } from './store.ts';

/** Settings → Terminal, as the Swift app's (`Sources/Murmur/TerminalPreferences.swift`): the font's size, a blinking
 *  cursor, Option as Alt and how much each terminal keeps. Kept on this machine and applied to every terminal at once. */
export interface TerminalSettings {
  fontSize: number;
  cursorBlink: boolean;
  /** Option sends what it would to a terminal on Linux (Meta), so its combinations reach the shell. */
  optionAsAlt: boolean;
  /** History kept in each terminal, in megabytes. */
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

/** What one line of a terminal's history costs the emulator: twelve bytes a cell on a line 120 cells wide. */
const LINE_BYTES = 12 * 120;
/** The lines of history `megabytes` hold. */
export const scrollbackLines = (megabytes: number) => Math.round((megabytes * 1_000_000) / LINE_BYTES);

/** The settings as the emulator takes them. */
export const xtermOptions = (settings: TerminalSettings) => ({
  fontSize: settings.fontSize,
  cursorBlink: settings.cursorBlink,
  macOptionIsMeta: settings.optionAsAlt,
  scrollback: scrollbackLines(settings.scrollbackMB),
});

const KEY = 'murmello.terminal.1';

/** What was kept, taking only what is one of the settings. */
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

/** Changes a setting; kept at once. */
export function setTerminal(change: Partial<TerminalSettings>): void {
  terminalSettings.set((now) => terminalFrom({ ...now, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(terminalSettings.get()));
  } catch {
    // Not kept: it holds until the page closes.
  }
}

/** Reads what was kept again: for a page that opens anew, and for the checks. */
export const restoreTerminal = () => terminalSettings.set(read());
