/**
 * Letting a phone in on this computer.
 *
 * The phone reaches a machine over SSH with a key of its own, which the machine has to accept first. A pairing does
 * that with nothing typed: this computer makes a key that is good once and for a few minutes, and allows it among the
 * person's `~/.ssh/authorized_keys` for one thing only, a script that takes the phone's public key and adds it there
 * (`restrict`, `command=`, `expiry-time=`: no shell, no forwarding, and SSH itself refuses the key once its time is
 * up). What the phone needs is shown as a QR code it scans: the one-time key, the user, the addresses this computer
 * answers at, and the key its SSH server shows, so the phone talks to this computer and no other. The script takes
 * the pairing's line out as it lets the phone in; ending the pairing takes out whatever is left.
 *
 * It all goes over this computer's own SSH server, which has to be on (Remote Login on a Mac). Nothing else listens
 * on a network.
 */

import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, networkInterfaces, userInfo } from 'node:os';
import path from 'node:path';
import encodeQR from 'qr';
import type { Outcome, PairingView } from './bridge.ts';

/** The port this computer's SSH server listens on: `MURMELLO_SSH_PORT`, else SSH's own. */
const PORT = Number(process.env.MURMELLO_SSH_PORT) || 22;
const KEYSCAN = '/usr/bin/ssh-keyscan';
/** How long a pairing stays open. */
const LASTS = 5 * 60_000;
/** What marks a pairing's line among the authorized keys. */
const MARK = 'murmello-pairing-';
/** The most addresses a code carries: each one more makes it denser to scan. */
const MOST_ADDRESSES = 5;

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** The key this computer's SSH server shows, asked of the server itself over loopback: the kind the phone asks for
 *  first, else the other it takes. Null when no SSH server answers. */
function hostKey(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      KEYSCAN,
      ['-T', '3', '-t', 'ed25519,ecdsa', '-p', String(PORT), '127.0.0.1'],
      { timeout: 8_000, encoding: 'utf8' },
      (_error, stdout) => {
        const keys = stdout
          .split('\n')
          .map((line) => line.trim().split(/\s+/))
          .filter((parts) => parts.length === 3 && !parts[0]?.startsWith('#'))
          .map((parts) => `${parts[1]} ${parts[2]}`);
        resolve(keys.find((key) => key.startsWith('ssh-ed25519 ')) ?? keys[0] ?? null);
      },
    );
  });
}

/** An address of a tailnet (100.64.0.0/10): it reaches this computer from anywhere the phone's tailnet does. */
function ofTailnet(address: string): boolean {
  const [first, second] = address.split('.').map(Number);
  return first === 100 && second !== undefined && second >= 64 && second <= 127;
}

/** Where this computer answers, the addresses that reach it from anywhere first: its tailnet's, then its name on the
 *  local network, then its addresses there. */
function addresses(): string[] {
  const found: string[] = [];
  for (const each of Object.values(networkInterfaces()).flat()) {
    if (!each || each.internal || each.family !== 'IPv4' || each.address.startsWith('169.254.')) continue;
    if (!found.includes(each.address)) found.push(each.address);
  }
  const name = hostname();
  return [
    ...found.filter(ofTailnet),
    ...(/^[A-Za-z0-9-]+\.local$/.test(name) ? [name] : []),
    ...found.filter((address) => !ofTailnet(address)),
  ].slice(0, MOST_ADDRESSES);
}

/** A raw Ed25519 public key as SSH writes one in a file of keys. */
function sshLine(key: Buffer): string {
  const part = (bytes: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  return `ssh-ed25519 ${Buffer.concat([part(Buffer.from('ssh-ed25519')), part(key)]).toString('base64')}`;
}

/** A time as `expiry-time` takes one: in this computer's own time zone. */
function stamp(time: number): string {
  const at = new Date(time);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

const keysFile = () => path.join(homedir(), '.ssh', 'authorized_keys');

/** The authorized keys with no pairing's line among them, and `line` added when there is one: every other line
 *  stays as the person wrote it. Nothing is written when nothing would change. */
function writeKeys(line: string | null): void {
  const file = keysFile();
  const was = existsSync(file) ? readFileSync(file, 'utf8') : '';
  let now = was
    .split('\n')
    .filter((each) => !each.includes(MARK))
    .join('\n');
  if (line) now = `${now}${now && !now.endsWith('\n') ? '\n' : ''}${line}\n`;
  if (now === was) return;
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, now, { mode: 0o600 });
}

/** What SSH runs for the one-time key, whatever the phone asks to run: what it asked is its public key, checked to
 *  be one key and nothing else, which goes among the authorized keys as this pairing's line comes out. */
const script = (keys: string, done: string) => `#!/bin/sh
key=$SSH_ORIGINAL_COMMAND
[ $(printf '%s' "$key" | wc -l) -eq 0 ] &&
  printf '%s\\n' "$key" | LC_ALL=C grep -Eqx 'ssh-ed25519 [A-Za-z0-9+/]{68} [A-Za-z0-9._-]{1,64}' ||
  { echo 'That is not a phone key.' >&2; exit 2; }
keys=${quote(keys)}
umask 077
kept=$(grep -vF ${quote(MARK)} "$keys" | grep -vxF "$key")
{ [ -z "$kept" ] || printf '%s\\n' "$kept"; printf '%s\\n' "$key"; } > "$keys.pairing" &&
  cat "$keys.pairing" > "$keys" && rm -f "$keys.pairing" || exit 1
: > ${quote(done)}
echo paired
`;

/** The pairing that is open, one at a time. */
export class Pairing {
  private readonly folder: string;
  private readonly name: () => string;
  private readonly paired: () => void;
  private open: { code: string; done: string; ends: NodeJS.Timeout; looks: NodeJS.Timeout } | null = null;
  /** Goes up at each end: a pairing still being set up when it was ended sees it and stops. */
  private ended = 0;

  /** `folder` holds the open pairing's script; `name` is what this computer goes by; `paired` is told when a phone
   *  was let in. */
  constructor(folder: string, name: () => string, paired: () => void) {
    this.folder = folder;
    this.name = name;
    this.paired = paired;
  }

  /** Opens a pairing, ending the one before it: what the page shows of it. Refused `pairing_unsupported` (Windows),
   *  `pairing_ssh_off` (no SSH server answers here), `pairing_failed` (the keys couldn't be written),
   *  `pairing_ended` (it was ended, or another opened, while this one was being set up). */
  async start(): Promise<Outcome<PairingView>> {
    this.end();
    if (process.platform === 'win32') return { failed: 'pairing_unsupported' };
    const turn = this.ended;
    const shown = await hostKey();
    if (turn !== this.ended) return { failed: 'pairing_ended' };
    if (!shown) return { failed: 'pairing_ssh_off' };
    try {
      const id = randomBytes(6).toString('hex');
      const until = Date.now() + LASTS;
      const key = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
      if (!key.d || !key.x) return { failed: 'pairing_failed' };
      const runs = path.join(this.folder, `${id}.sh`);
      const done = path.join(this.folder, `${id}.done`);
      mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      writeFileSync(runs, script(keysFile(), done), { mode: 0o700 });
      // Inside the option's double quotes a double quote is written with a backslash before it.
      const command = `/bin/sh ${quote(runs)}`.replace(/"/g, '\\"');
      writeKeys(
        `restrict,command="${command}",expiry-time="${stamp(until)}" ${sshLine(Buffer.from(key.x, 'base64url'))} ${MARK}${id}`,
      );
      const reached = addresses();
      const code = JSON.stringify({
        murmello: 1,
        n: this.name(),
        u: userInfo().username,
        p: PORT,
        a: reached,
        h: shown,
        k: Buffer.from(key.d, 'base64url').toString('base64'),
      });
      this.open = {
        code,
        done,
        ends: setTimeout(() => this.end(), LASTS),
        // The script leaves a note when it let a phone in.
        looks: setInterval(() => {
          if (!existsSync(done)) return;
          this.end();
          this.paired();
        }, 500),
      };
      return {
        done: {
          rows: encodeQR(code, 'raw', { ecc: 'medium', border: 2 }).map((row) =>
            row.map((dark) => (dark ? '1' : '0')).join(''),
          ),
          until,
          addresses: reached,
        },
      };
    } catch {
      this.end();
      return { failed: 'pairing_failed' };
    }
  }

  /** The open pairing's code as text, for a phone that can't scan it; null when none is open. */
  code(): string | null {
    return this.open?.code ?? null;
  }

  /** Ends the pairing: its key is allowed no more and its script is gone. A phone already let in stays in. */
  end(): void {
    this.ended += 1;
    if (this.open) {
      clearTimeout(this.open.ends);
      clearInterval(this.open.looks);
      this.open = null;
    }
    try {
      rmSync(this.folder, { recursive: true, force: true });
      writeKeys(null);
    } catch {
      // The line left behind is refused by SSH once its time is up, and comes out with the next pairing.
    }
  }
}
