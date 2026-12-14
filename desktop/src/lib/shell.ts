import type { ShellBridge } from '../../shell/bridge.ts';

declare global {
  interface Window {
    murmelloShell?: ShellBridge;
  }
}

export const shell = (): ShellBridge | null => window.murmelloShell ?? null;

export const usesCommandKey = (): boolean =>
  shell() ? shell()?.platform === 'darwin' : /Mac/.test(navigator.platform);
