import { holdsParts, type Profile } from './profiles.ts';

export interface SentSetUp {
  name: string;
  folder: string;
  holds: string;
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim();
const NOTHING = 'nothing yet';

const asked = (profile: Profile) =>
  [
    `Your working folder is a Claude Code settings folder: ${
      profile.own
        ? 'my own, the one Claude Code uses outside Murmello'
        : `the profile “${line(profile.name)}” in Murmello`
    }. Agents made on it read their settings, instructions, skills, subagents, commands, plugins and MCP servers from it, so what changes here is what they start with. You are on it yourself.`,
    'Start by looking at what the folder holds, and tell me in a few lines. Then say what you can set up with me here, a line each: instructions every agent on it reads (CLAUDE.md), settings (settings.json: the model, permissions, hooks, environment), skills, subagents, commands, plugins from a marketplace, and MCP servers. Then ask me what agents on this profile are for, and change nothing until I answer.',
    profile.own
      ? null
      : 'Claude Code’s own commands (claude plugin, claude mcp add --scope user) change this profile when CLAUDE_CONFIG_DIR is this folder: check that it is before you run one.',
    'Leave its sign-in, its conversations and its history as they are.',
  ]
    .filter((part): part is string => part !== null)
    .join('\n\n');

export function setUpMessage(profile: Profile): string {
  const holds = holdsParts(profile.holds);
  const block = [
    `Set up profile: ${line(profile.name)}`,
    `Folder: ${line(profile.directory)}`,
    `Holds: ${holds.length ? holds.join(' · ') : NOTHING}`,
  ].join('\n');
  return `${block}\n\n${asked(profile)}`;
}

const BLOCK = /^Set up profile: (.*)\nFolder: (.*)\nHolds: (.*)(?=\n|$)/;

export function splitSetUp(text: string): { text: string; setUp: SentSetUp | null } {
  const found = BLOCK.exec(text);
  if (!found) return { text, setUp: null };
  const [all, name = '', folder = '', holds = ''] = found;
  return {
    text: text.slice(all.length).trim(),
    setUp: { name, folder, holds: holds === NOTHING ? '' : holds },
  };
}

export function setUpLine(text: string): string | null {
  const { setUp } = splitSetUp(text);
  return setUp ? `Set up profile: ${setUp.name}` : null;
}
