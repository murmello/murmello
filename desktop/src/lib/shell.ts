import type { ShellBridge } from '../../shell/bridge.ts';

declare global {
  interface Window {
    murmelloShell?: ShellBridge;
  }
}

/** The shell around this page, or null in a browser, where there is none. */
export const shell = (): ShellBridge | null => window.murmelloShell ?? null;

/** Whether ⌘ is the key for the app's shortcuts (a Mac) or Ctrl is. */
export const usesCommandKey = (): boolean =>
  shell() ? shell()?.platform === 'darwin' : /Mac/.test(navigator.platform);
