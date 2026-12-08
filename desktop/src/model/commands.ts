import { splitAttachments } from './attached.ts';
import type { Entry, PanelName, RuntimeCommand } from './types.ts';
import type { CommandView } from './ui.ts';

/** The `/` commands of an agent's reply box: Murmello's own, which never reach the coding agent, then the coding
 *  agent's own, then its skills' and plugins'. */

/** A command as the menu and Help list it. */
export interface Listed {
  name: string;
  description: string;
  hint?: string;
  aliases?: string[];
}

/** A group of commands under a quiet heading. */
export interface CommandGroup {
  id: 'own' | 'runtime' | 'more';
  title: string;
  commands: Listed[];
}

/** One of Murmello's own commands: what it opens, if it opens a view of its own. */
export interface OwnCommand extends Listed {
  view?: CommandView;
}

/** The panel each panel command shows, and its title. */
export const panelTitles: Record<PanelName, string> = {
  usage: 'Usage',
  status: 'Status',
  memory: 'Memory',
  hooks: 'Hooks',
  skills: 'Skills',
  permissions: 'Permissions',
  plugins: 'Plugins',
  sandbox: 'Sandbox',
  'output-styles': 'Output style',
};

/** Murmello's own commands that are always offered, in the order the menu lists them. The ones that depend on what the
 *  agent's coding agent offers (a model to choose, fast mode) are added by the reply box. */
export const ownCommands: OwnCommand[] = [
  { name: 'context', description: 'See what fills its context', view: 'context' },
  { name: 'mcp', description: 'See its MCP servers and how each is', view: 'mcp' },
  {
    name: 'usage',
    aliases: ['cost', 'stats'],
    description: 'See what it has used, and the limits left',
    view: 'usage',
  },
  { name: 'status', description: 'See its version, account and model', view: 'status' },
  {
    name: 'permissions',
    hint: '[mode]',
    description: 'See what it may do without asking',
    view: 'permissions',
  },
  { name: 'memory', description: 'See the memory files it reads', view: 'memory' },
  { name: 'hooks', description: 'See the hooks that run around its tools', view: 'hooks' },
  { name: 'skills', description: 'See the skills it has', view: 'skills' },
  { name: 'plugins', aliases: ['plugin'], description: 'See its plugins', view: 'plugins' },
  { name: 'sandbox', description: 'See how its commands are confined', view: 'sandbox' },
  {
    name: 'output-style',
    hint: '[style]',
    description: 'See and choose how it writes its replies',
    view: 'output-styles',
  },
  { name: 'btw', hint: '<question>', description: 'Ask a side question, apart from the conversation' },
  { name: 'tasks', description: 'See what it runs in the background', view: 'tasks' },
  { name: 'help', description: 'See every command', view: 'help' },
  { name: 'export', description: 'Copy the conversation as Markdown' },
  { name: 'extra-usage', aliases: ['usage-credits'], description: 'Get more usage, in your browser' },
];

/** Where more usage is had: the plan's own page, in the person's browser. */
export const EXTRA_USAGE = 'https://claude.ai/settings/usage';

/** A command typed in full, its name and what follows it: `/model opus` is `model` and `opus`. */
export const commandOf = (draft: string) => {
  const found = /^\/(\S+)\s*([\s\S]*)$/.exec(draft.trim());
  return found ? { name: (found[1] ?? '').toLowerCase(), rest: (found[2] ?? '').trim() } : null;
};

/** The command a name typed means among these: its own name, else one it answers to. */
export const named = <T extends Listed>(commands: T[], name: string): T | undefined =>
  commands.find((each) => each.name === name) ?? commands.find((each) => each.aliases?.includes(name));

/** The menu's groups: Murmello's own first, then the coding agent's own (`runtimeName`), then skills and plugins. A
 *  command of the coding agent's that one of Murmello's answers for is left out. */
export function commandGroups(own: Listed[], runtime: RuntimeCommand[], runtimeName: string): CommandGroup[] {
  const taken = new Set(own.flatMap((each) => [each.name, ...(each.aliases ?? [])]));
  const theirs = runtime.filter((each) => !taken.has(each.name));
  const listed = (each: RuntimeCommand): Listed => ({
    name: each.name,
    description: each.description,
    ...(each.hint ? { hint: each.hint } : {}),
    ...(each.aliases?.length ? { aliases: each.aliases } : {}),
  });
  return [
    { id: 'own' as const, title: 'Murmello', commands: own },
    { id: 'runtime' as const, title: runtimeName, commands: theirs.filter((each) => each.builtin).map(listed) },
    { id: 'more' as const, title: 'Skills and plugins', commands: theirs.filter((each) => !each.builtin).map(listed) },
  ].filter((group) => group.commands.length);
}

/** The groups narrowed to what was typed after the `/`: in each, the commands whose name starts so, then those an
 *  alias of which starts so, then those that only hold it. Groups left empty go. */
export function narrowed(groups: CommandGroup[], typed: string): CommandGroup[] {
  const wanted = typed.toLowerCase();
  if (!wanted) return groups;
  const rank = (each: Listed) => {
    const name = each.name.toLowerCase();
    const aliases = (each.aliases ?? []).map((alias) => alias.toLowerCase());
    if (name.startsWith(wanted)) return 0;
    if (aliases.some((alias) => alias.startsWith(wanted))) return 1;
    if (name.includes(wanted)) return 2;
    if (aliases.some((alias) => alias.includes(wanted))) return 3;
    return -1;
  };
  return groups
    .map((group) => ({
      ...group,
      commands: group.commands
        .map((each, at) => ({ each, at, rank: rank(each) }))
        .filter((found) => found.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.at - b.at)
        .map((found) => found.each),
    }))
    .filter((group) => group.commands.length);
}

/** How a command's output is drawn: as Markdown, in the code face keeping its columns (a table laid out with spaces,
 *  or drawn with box lines), or as plain lines. */
export type OutputForm = 'markdown' | 'fixed' | 'plain';

/** A terminal's colour and cursor codes, which a page has no use for. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape character is what these codes begin with
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/** A command's output without a terminal's codes, and with no blank lines before or after it. */
export const outputText = (text: string) => text.replace(ESCAPES, '').replace(/^\s*\n|\s+$/g, '');

export function outputForm(text: string): OutputForm {
  const lines = text.split('\n');
  // A Markdown table has a line of dashes between pipes under its head; a heading starts with hashes.
  if (lines.some((line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line))) return 'markdown';
  if (lines.some((line) => /^#{1,6}\s+\S/.test(line))) return 'markdown';
  // Box lines, or two lines or more with a run of spaces inside them, line up in columns.
  if (/[─│┌┐└┘├┤┬┴┼═║╭╮╰╯█░▒▓⛁⛀⛶]/.test(text)) return 'fixed';
  if (lines.filter((line) => /\S {2,}\S/.test(line.trimStart())).length >= 2) return 'fixed';
  if (lines.some((line) => /^\s*([-*+]|\d+\.)\s+\S/.test(line) || /\[[^\]]+\]\([^)]+\)|\*\*\S|`[^`]+`/.test(line)))
    return 'markdown';
  return 'plain';
}

/** Output longer than this many lines is folded, with Show all under it. */
export const FOLDED_LINES = 12;

/** The conversation as Markdown, in order: who said each, then what. Only the person's messages and the replies. */
export function conversationMarkdown(entries: Entry[], agentName: string): string {
  const said: string[] = [];
  for (const entry of entries) {
    if (entry.kind === 'mine' && !entry.sending) {
      const text = splitAttachments(entry.text).text.trim();
      if (text) said.push(`**${entry.from ?? 'You'}**\n\n${text}`);
    } else if (entry.kind === 'say' && !entry.streaming && entry.text.trim()) {
      said.push(`**${agentName}**\n\n${entry.text.trim()}`);
    }
  }
  return `${said.join('\n\n---\n\n')}\n`;
}
