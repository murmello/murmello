import { splitAttachments } from './attached.ts';
import type { Entry, PanelName, RuntimeCommand } from './types.ts';
import type { CommandView } from './ui.ts';

export interface Listed {
  name: string;
  description: string;
  hint?: string;
  aliases?: string[];
}

export interface CommandGroup {
  id: 'own' | 'runtime' | 'more';
  title: string;
  commands: Listed[];
}

export interface OwnCommand extends Listed {
  view?: CommandView;
}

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

export const EXTRA_USAGE = 'https://claude.ai/settings/usage';

export const commandOf = (draft: string) => {
  const found = /^\/(\S+)\s*([\s\S]*)$/.exec(draft.trim());
  return found ? { name: (found[1] ?? '').toLowerCase(), rest: (found[2] ?? '').trim() } : null;
};

export const named = <T extends Listed>(commands: T[], name: string): T | undefined =>
  commands.find((each) => each.name === name) ?? commands.find((each) => each.aliases?.includes(name));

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

export type OutputForm = 'markdown' | 'fixed' | 'plain';

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape character is what these codes begin with
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export const outputText = (text: string) => text.replace(ESCAPES, '').replace(/^\s*\n|\s+$/g, '');

export function outputForm(text: string): OutputForm {
  const lines = text.split('\n');
  if (lines.some((line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line))) return 'markdown';
  if (lines.some((line) => /^#{1,6}\s+\S/.test(line))) return 'markdown';
  if (/[─│┌┐└┘├┤┬┴┼═║╭╮╰╯█░▒▓⛁⛀⛶]/.test(text)) return 'fixed';
  if (lines.filter((line) => /\S {2,}\S/.test(line.trimStart())).length >= 2) return 'fixed';
  if (lines.some((line) => /^\s*([-*+]|\d+\.)\s+\S/.test(line) || /\[[^\]]+\]\([^)]+\)|\*\*\S|`[^`]+`/.test(line)))
    return 'markdown';
  return 'plain';
}

export const FOLDED_LINES = 12;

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
