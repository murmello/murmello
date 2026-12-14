import type { Source } from './source.ts';
import { keepShell } from './terminal-panes.ts';
import { anotherOf, showTab, ui, viewOf } from './ui.ts';

export function openShell(source: Source, agent: string): string | null {
  const made = source.newTerminal(agent);
  if (!made) return null;
  const tab = anotherOf(viewOf(ui.get(), agent), 'terminal');
  keepShell(agent, tab, made);
  showTab(agent, tab);
  return made;
}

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
  window.setTimeout(type, 2000);
}
