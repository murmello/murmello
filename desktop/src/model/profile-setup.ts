import { holdsParts, type Profile } from './profiles.ts';

/**
 * Setting a profile up in a chat: the message that asks an agent on the profile, working in the profile's own
 * folder, to set it up with the person. The message opens with the profile as the agent reads it (its name, its
 * folder, what it holds), then what the agent is asked to do. The conversation reads the profile back from what was
 * sent and shows it as a card (`agent/ProfileSetUpCard.tsx`); the engine has no notion of it.
 */

/** A profile read back from the message that asked for it to be set up. */
export interface SentSetUp {
  name: string;
  folder: string;
  /** What it held when asked, as one line; empty for a profile with nothing set up. */
  holds: string;
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim();
const NOTHING = 'nothing yet';

/** What the agent is asked: to say what the folder holds and what can be set up, and to ask before changing it. */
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

/** The message that asks for a profile to be set up: the profile, then what is asked. */
export function setUpMessage(profile: Profile): string {
  const holds = holdsParts(profile.holds);
  const block = [
    `Set up profile: ${line(profile.name)}`,
    `Folder: ${line(profile.directory)}`,
    `Holds: ${holds.length ? holds.join(' · ') : NOTHING}`,
  ].join('\n');
  return `${block}\n\n${asked(profile)}`;
}

// Only at the very start of a message: one quoted further down stays the words it is.
const BLOCK = /^Set up profile: (.*)\nFolder: (.*)\nHolds: (.*)(?=\n|$)/;

/** A message's words and the profile it asks to set up, read back from what was sent (`setUpMessage`). */
export function splitSetUp(text: string): { text: string; setUp: SentSetUp | null } {
  const found = BLOCK.exec(text);
  if (!found) return { text, setUp: null };
  const [all, name = '', folder = '', holds = ''] = found;
  return {
    text: text.slice(all.length).trim(),
    setUp: { name, folder, holds: holds === NOTHING ? '' : holds },
  };
}

/** A message that asks for a profile to be set up, in a line: for a list of messages waiting to be sent. */
export function setUpLine(text: string): string | null {
  const { setUp } = splitSetUp(text);
  return setUp ? `Set up profile: ${setUp.name}` : null;
}
