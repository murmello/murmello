export function splitCommand(typed: string): string[] {
  return [...typed.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');
}

export const joinCommand = (command: string[]) =>
  command.map((word) => (/\s/.test(word) ? `"${word}"` : word)).join(' ');
