export function splitCommand(typed: string): string[] {
  return [...typed.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');
}

export const joinCommand = (command: string[]) =>
  command.map((word) => (/\s/.test(word) ? `"${word}"` : word)).join(' ');

const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

export const shellWord = (word: string) => (PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

const OWN_SHELL = 'exec "$SHELL" -l';
const SHELL_READS = /[|&;<>()$`\\*?[\]{}~!#]|^\w+=/;

export function commandFor(line: string): string[] {
  const typed = line.trim();
  if (!typed) return ['sh', '-c', OWN_SHELL];
  return SHELL_READS.test(typed) ? ['sh', '-c', typed] : splitCommand(typed);
}

export function commandShown(command: string[]): string {
  const [program, flag, line] = command;
  if (command.length !== 3 || program !== 'sh' || flag !== '-c' || line === undefined) return joinCommand(command);
  return line === OWN_SHELL ? 'a shell' : line;
}
