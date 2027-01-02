export function splitCommand(typed: string): string[] {
  return [...typed.matchAll(/(?:"[^"]*"|'[^']*'|\S)+/g)].map(([word]) =>
    word.replace(/"([^"]*)"|'([^']*)'/g, (_, double?: string, single?: string) => double ?? single ?? ''),
  );
}

export const joinCommand = (command: string[]) =>
  command.map((word) => (/\s|^$/.test(word) ? `"${word}"` : word)).join(' ');

const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

export const shellWord = (word: string) => (PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

const NEEDS_ESCAPING = /[^\w@%+=:,./\-\u0080-\uffff]/g;

export const escapedPath = (path: string) => path.replace(NEEDS_ESCAPING, '\\$&');

export const onOneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, ' ').trim();

const OWN_SHELL = 'exec "$SHELL" -l';
const SHELL = /^(?:.*\/)?(?:ba|z|fi|da|k|tc|c)?sh$/;
const SHELL_READS = /[|&;<>()$`\\*?[\]{}~!#]|^\w+=/;

export function commandFor(line: string): string[] {
  const typed = line.trim();
  if (!typed) return ['sh', '-c', OWN_SHELL];
  return SHELL_READS.test(typed) ? ['sh', '-c', typed] : splitCommand(typed);
}

const SETS_A_VARIABLE = /^(?:\w+=(?:"[^"]*"|'[^']*'|[^\s"'])*\s+)+/;
const PROGRAM = /^(?!-)[\w@%+=:.-]+$|^\/[\w@%+=:./-]+$/;

export function programIn(line: string): string | null {
  const [first = ''] = splitCommand(line.trim().replace(SETS_A_VARIABLE, ''));
  return PROGRAM.test(first) ? first : null;
}

export function isShell(command: string[]): boolean {
  const [program = '', flag, line] = command;
  if (!SHELL.test(program)) return false;
  return line === OWN_SHELL || flag === undefined || (command.length === 2 && flag.startsWith('-'));
}

export function commandShown(command: string[]): string {
  const [program, flag, line] = command;
  if (command.length !== 3 || program !== 'sh' || flag !== '-c' || line === undefined) return joinCommand(command);
  return line === OWN_SHELL ? 'a shell' : line;
}
