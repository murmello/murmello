import { execFile } from 'node:child_process';
import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const KEYGEN = '/usr/bin/ssh-keygen';
const MKFIFO = '/usr/bin/mkfifo';

const OWN_KEYS = ['id_rsa', 'id_ecdsa', 'id_ecdsa_sk', 'id_ed25519', 'id_ed25519_sk'];

export function identityOptions(keyFile: string): string[] {
  if (!existsSync(keyFile)) return [];
  const own = OWN_KEYS.map((name) => path.join(homedir(), '.ssh', name)).filter((file) => existsSync(file));
  return [keyFile, ...own].flatMap((file) => ['-o', `IdentityFile="${file.replaceAll('%', '%%')}"`]);
}

function execute(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout: 20_000 }, (error) => (error ? reject(error) : resolve()));
  });
}

export async function ownKey(keyFile: string, comment: string): Promise<string> {
  if (!existsSync(keyFile) || !existsSync(`${keyFile}.pub`)) {
    mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
    rmSync(keyFile, { force: true });
    rmSync(`${keyFile}.pub`, { force: true });
    const plain = comment.replace(/[^\x20-\x7e]/g, '').trim() || 'Murmello';
    await execute(KEYGEN, ['-q', '-t', 'ed25519', '-N', '', '-C', plain, '-f', keyFile]);
  }
  return readFileSync(`${keyFile}.pub`, 'utf8').trim();
}

const ASKPASS = '#!/bin/sh\nexec cat "$MURMELLO_ASKPASS_PIPE"\n';

const SIGN_IN_OPTIONS = [
  '-o',
  'BatchMode=no',
  '-o',
  'PubkeyAuthentication=no',
  '-o',
  'PreferredAuthentications=keyboard-interactive,password',
  '-o',
  'NumberOfPasswordPrompts=1',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'StrictHostKeyChecking=accept-new',
];

const INSTALL = `
umask 077
mkdir -p "$HOME/.ssh" || exit 1
key=$(cat)
[ -n "$key" ] || exit 1
keys="$HOME/.ssh/authorized_keys"
if ! grep -qxF "$key" "$keys" 2>/dev/null; then
  if [ -s "$keys" ] && [ -n "$(tail -c 1 "$keys")" ]; then echo >> "$keys"; fi
  printf '%s\\n' "$key" >> "$keys"
fi
`;

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function installKey(
  ssh: string,
  host: string,
  publicKey: string,
  password: string,
): Promise<string | null> {
  if (!password || /[\r\n]/.test(password)) return 'Permission denied';
  const folder = mkdtempSync(path.join(tmpdir(), 'murmello-sign-in-'));
  const pipe = path.join(folder, 'answer');
  const helper = path.join(folder, 'askpass');
  let over = false;
  let answering: Promise<void> = Promise.resolve();
  try {
    writeFileSync(helper, ASKPASS, { mode: 0o700 });
    await execute(MKFIFO, ['-m', '600', pipe]);
    answering = (async () => {
      while (!over) {
        const handle = await open(pipe, 'w');
        try {
          if (!over) await handle.write(`${password}\n`);
        } finally {
          await handle.close();
        }
        await wait(200);
      }
    })().catch(() => undefined);
    return await new Promise<string | null>((resolve) => {
      const child = execFile(
        ssh,
        [...SIGN_IN_OPTIONS, host, `sh -c ${quote(INSTALL)}`],
        {
          timeout: 60_000,
          encoding: 'utf8',
          env: {
            ...process.env,
            SSH_ASKPASS: helper,
            SSH_ASKPASS_REQUIRE: 'force',
            MURMELLO_ASKPASS_PIPE: pipe,
            DISPLAY: process.env.DISPLAY ?? ':0',
          },
        },
        (error, _stdout, stderr) => resolve(error ? stderr.trim() || error.message : null),
      );
      child.stdin?.end(`${publicKey}\n`);
    });
  } catch (error) {
    return String(error);
  } finally {
    over = true;
    try {
      const reader = openSync(pipe, constants.O_RDONLY | constants.O_NONBLOCK);
      await answering;
      closeSync(reader);
    } catch {}
    rmSync(folder, { recursive: true, force: true });
  }
}
