import { createStore } from './store.ts';

const KEY = 'murmello.workspace-command.1';
const FIRST = 'claude';
export const COMMAND_LENGTH = 400;

function read(): string {
  try {
    const kept = localStorage.getItem(KEY)?.trim();
    return kept ? kept.slice(0, COMMAND_LENGTH) : FIRST;
  } catch {
    return FIRST;
  }
}

export const workspaceCommand = createStore<string>(read());

export function setWorkspaceCommand(typed: string): void {
  const command = typed.trim().slice(0, COMMAND_LENGTH) || FIRST;
  workspaceCommand.set(() => command);
  try {
    localStorage.setItem(KEY, command);
  } catch {}
}
