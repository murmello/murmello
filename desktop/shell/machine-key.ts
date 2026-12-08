/**
 * This computer's own SSH key for reaching other machines, and the one sign-in that puts it on a machine.
 *
 * The app never answers a question over SSH (`BatchMode`), so a machine that doesn't know the person's keys refuses
 * it. For that machine the app keeps a key of its own, made the first time it is needed and offered on every
 * connection. To put it there the person types their password on that machine once: SSH signs in with it and one line
 * is added to `~/.ssh/authorized_keys` there, after which the key is enough.
 *
 * The password goes to SSH and nowhere else. SSH asks for it through a program (`SSH_ASKPASS`) that reads it from a
 * pipe this process writes, in a folder only the person can open: it is never in a file, an argument or the
 * environment, and it is not kept.
 */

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

/** The keys SSH offers by itself. Naming a key leaves them out, so they are named after it. */
const OWN_KEYS = ['id_rsa', 'id_ecdsa', 'id_ecdsa_sk', 'id_ed25519', 'id_ed25519_sk'];

/** The options that offer the app's key, once it is made, and the person's own keys as SSH would without it. Keys in
 *  the person's SSH agent and those their SSH config names are offered as ever. */
export function identityOptions(keyFile: string): string[] {
  if (!existsSync(keyFile)) return [];
  const own = OWN_KEYS.map((name) => path.join(homedir(), '.ssh', name)).filter((file) => existsSync(file));
  return [keyFile, ...own].flatMap((file) => ['-o', `IdentityFile=${file}`]);
}

function execute(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout: 20_000 }, (error) => (error ? reject(error) : resolve()));
  });
}

/** The app's public key, as one line of `authorized_keys`: the pair is made first where there is none, without a
 *  passphrase (the app asks nothing when it connects), in a folder only the person can open. `comment` ends the line,
 *  so the person can tell whose it is on the machine it was added to. */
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

/** What SSH runs to ask its question: it says what the pipe holds. */
const ASKPASS = '#!/bin/sh\nexec cat "$MURMELLO_ASKPASS_PIPE"\n';

/** Signs in with a password only, asked once, and trusts a host's key the first time it is seen. */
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

/** Adds the line on its input to the person's `authorized_keys` there, unless it is there already. A file whose last
 *  line has no end is given one first, so the key starts a line of its own. */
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

/**
 * Signs in to a machine with the person's password there and adds a public key to their `authorized_keys`. Null once
 * it is there; else what SSH said.
 */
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
    // Opening the pipe to write waits until SSH's question opens it to read: each question is answered as it is
    // asked, for as long as the sign-in runs.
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
      // The write still waiting for a question is given a reader, so it ends.
      const reader = openSync(pipe, constants.O_RDONLY | constants.O_NONBLOCK);
      await answering;
      closeSync(reader);
    } catch {
      // The pipe was never made: nothing waits on it.
    }
    rmSync(folder, { recursive: true, force: true });
  }
}
