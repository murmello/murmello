import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, networkInterfaces, userInfo } from 'node:os';
import path from 'node:path';
import encodeQR from 'qr';
import type { Outcome, PairingView } from './bridge.ts';

const PORT = Number(process.env.MURMELLO_SSH_PORT) || 22;
const KEYSCAN = '/usr/bin/ssh-keyscan';
const LASTS = 5 * 60_000;
const MARK = 'murmello-pairing-';
const MOST_ADDRESSES = 5;

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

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

function ofTailnet(address: string): boolean {
  const [first, second] = address.split('.').map(Number);
  return first === 100 && second !== undefined && second >= 64 && second <= 127;
}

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

function sshLine(key: Buffer): string {
  const part = (bytes: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  return `ssh-ed25519 ${Buffer.concat([part(Buffer.from('ssh-ed25519')), part(key)]).toString('base64')}`;
}

function stamp(time: number): string {
  const at = new Date(time);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

const keysFile = () => path.join(homedir(), '.ssh', 'authorized_keys');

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

export class Pairing {
  private readonly folder: string;
  private readonly name: () => string;
  private readonly paired: () => void;
  private open: { code: string; done: string; ends: NodeJS.Timeout; looks: NodeJS.Timeout } | null = null;
  private ended = 0;

  constructor(folder: string, name: () => string, paired: () => void) {
    this.folder = folder;
    this.name = name;
    this.paired = paired;
  }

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

  code(): string | null {
    return this.open?.code ?? null;
  }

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
    } catch {}
  }
}
