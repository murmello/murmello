import type { Source } from './source.ts';
import { keepShell } from './terminal-panes.ts';
import { anotherOf, showTab, ui, viewOf } from './ui.ts';

/** Opens a new shell beside an agent, in a Terminal tab of its own shown in front. The answer is the shell, or null
 *  when the source can't open one. */
export function openShell(source: Source, agent: string): string | null {
  const made = source.newTerminal(agent);
  if (!made) return null;
  const tab = anotherOf(viewOf(ui.get(), agent), 'terminal');
  keepShell(agent, tab, made);
  showTab(agent, tab);
  return made;
}

/**
 * Runs commands in a new shell beside an agent, in a Terminal tab of its own shown in front: the person pressed Run on
 * a block of them in the conversation. They are typed as the person would type them, a line at a time, once the shell
 * has said its first words (its prompt), so none is lost while it starts.
 */
export function runInShell(source: Source, agent: string, commands: string): void {
  const made = openShell(source, agent);
  if (!made) return;
  const link = source.connectTerminal(agent, made, { cols: 100, rows: 30 });
  let typed = false;
  const type = () => {
    if (typed) return;
    typed = true;
    link.send(`${commands.replace(/\n+$/, '')}\n`);
    window.setTimeout(() => link.close(), 500);
  };
  const heard = link.onOutput(() => {
    heard();
    window.setTimeout(type, 150);
  });
  // A shell that says nothing at first still gets them, a moment later.
  window.setTimeout(type, 2000);
}
