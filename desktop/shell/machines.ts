/**
 * The machines the app reaches: this one, whose engine `engine.ts` keeps, and others reached over SSH.
 *
 * Another machine is reached with the person's own SSH (their keys, their `~/.ssh/config`, a name on their private
 * network) and with a key of the app's own, which the person puts on a machine by signing in there once with their
 * password (`machine-key.ts`); the app keeps no password. Over SSH the shell looks at the engine there; when none
 * runs it copies this app's engine and drivers to `~/.murmello/runtime` (a machine of the same kind as this one:
 * the engine is built for it) and starts it in a process of its own, which outlives the connection, allowing the
 * person's other computers to start agents there (`MURMELLO_REMOTE`), since they added it to use it. Then it forwards a
 * port on this machine's loopback to the engine's, so the page reaches that engine as it reaches this one's, and the
 * shell adds to every request (`serveEngines`) the token that engine wrote for the person's other computers
 * (`remote.json`): what it allows is that machine's level, set there. Its owner's token (`engine.json`) is never read
 * here. Nothing listens on a network.
 *
 * What the person names and adds is kept in `machines.json` in the app's data folder.
 */

import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { MachineView, Outcome } from './bridge.ts';
import type { Engine } from './engine.ts';
import { identityOptions, installKey, ownKey } from './machine-key.ts';

interface Kept {
  /** The name this machine goes by, when the person gave it one. */
  thisName?: string;
  ssh: { id: string; name: string; host: string }[];
}

/** What the probe says of a machine (`PROBE`). */
interface Probe {
  os: string;
  arch: string;
  /** An engine runs there. */
  alive: boolean;
  /** Where it listens and the token it wrote for other computers; null when it wrote none (an older engine). */
  engine: { url: string; token: string } | null;
  sum: string;
  dsum: string;
  node: boolean;
}

/** The SSH program: `MURMELLO_SSH`, else the system's. */
const SSH = process.env.MURMELLO_SSH ?? '/usr/bin/ssh';
/** Never asks the person anything (no password prompt the app couldn't show), trusts a host's key the first time it
 *  is seen and refuses one that changed, and notices a connection gone quiet within about 45 seconds. */
const SSH_OPTIONS = [
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'StrictHostKeyChecking=accept-new',
  '-o',
  'ServerAliveInterval=15',
  '-o',
  'ServerAliveCountMax=3',
];
/** How often a connected machine is looked at, and how long a reconnection waits at most. */
const LOOK_EVERY = 15_000;
const RETRY_AT_MOST = 60_000;

/** Where the engine keeps its data on the machine (as `dirs::data_dir` places it), and the app's copy of it. */
const PLACES = `
if [ "$(uname -s)" = Darwin ]; then data="$HOME/Library/Application Support/Murmello/Engine"
else data="\${XDG_DATA_HOME:-$HOME/.local/share}/Murmello/Engine"; fi
runtime="$HOME/.murmello/runtime"
`;

/** Says, as one line of JSON: the machine's kind, whether an engine runs there and, from its `remote.json` when that
 *  engine wrote it, where it listens and the token for other computers; the copy of the app's engine and drivers it has
 *  (their SHA-256), and whether its login shell finds Node.js. Only the process is read from `engine.json`. */
const PROBE = `${PLACES}
alive=false; engine=null
pid_in() { sed -n 's/.*"pid":\\([0-9][0-9]*\\).*/\\1/p' "$1"; }
if [ -f "$data/engine.json" ]; then
  pid=$(pid_in "$data/engine.json")
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    alive=true
    if [ -f "$data/remote.json" ] && [ "$(pid_in "$data/remote.json")" = "$pid" ]; then engine=$(cat "$data/remote.json"); fi
  fi
fi
sum() { if [ -f "$1" ]; then (shasum -a 256 "$1" 2>/dev/null || sha256sum "$1") | cut -d' ' -f1; fi; }
has() { if "\${SHELL:-sh}" -lc "command -v $1" >/dev/null 2>&1; then echo true; else echo false; fi; }
printf '{"os":"%s","arch":"%s","alive":%s,"engine":%s,"sum":"%s","dsum":"%s","node":%s}\\n' \\
  "$(uname -s)" "$(uname -m)" "$alive" "$engine" "$(sum "$runtime/murmello-engine")" \\
  "$(sum "$runtime/drivers/main.mjs")" "$(has node)"
`;

/** Starts the app's copy of the engine in a process of its own, its output in its log, deaf to the hang-up the
 *  connection's end sends. (macOS's `nohup` refuses to start anything where SSH gives it no terminal.) */
const START = `${PLACES}
mkdir -p "$data" && cd "$HOME" || exit 1
(trap '' HUP; MURMELLO_REMOTE=full exec "$runtime/murmello-engine") >> "$data/engine.log" 2>&1 < /dev/null &
`;

/** Puts what arrives on its input at a path under `~/.murmello/runtime`, whole or not at all. */
const put = (relative: string, mode: string) => `${PLACES}
mkdir -p "$(dirname "$runtime/${relative}")" && cat > "$runtime/${relative}.new" && chmod ${mode} "$runtime/${relative}.new" && mv -f "$runtime/${relative}.new" "$runtime/${relative}"
`;

/** A host as the person types it for SSH: a name, an alias, `user@host`, an address. Never an option. */
const isHost = (host: string) => /^[A-Za-z0-9_][A-Za-z0-9._@:%-]*$/.test(host) && host.length <= 200;
const nameOf = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, 60);

/** What the person can do about a machine that refused the sign-in: sign in once with their password there, or,
 *  where it takes keys only, add this computer's key there by hand. Null for any other failure. */
function needsOf(said: string): MachineView['needs'] {
  const ways = /Permission denied \(([^)]*)\)/i.exec(said)?.[1];
  if (ways === undefined) return /Permission denied/i.test(said) ? 'password' : null;
  return /password|keyboard-interactive/.test(ways) ? 'password' : 'key';
}

/** What SSH said when it failed, in the person's words. */
function sshWords(said: string, host: string): string {
  if (/Permission denied/i.test(said))
    return needsOf(said) === 'key'
      ? `${host} doesn’t know this computer yet, and takes keys only. Add this computer’s key to ~/.ssh/authorized_keys there.`
      : `${host} doesn’t know this computer yet. Sign in once with your password there.`;
  if (/Could not resolve hostname|Name or service not known/i.test(said)) return `No machine answers to ${host}.`;
  if (/Connection refused/i.test(said))
    return `${host} has SSH turned off. On a Mac, turn on Remote Login in System Settings, under General, Sharing.`;
  if (/timed out|No route to host|Network is unreachable/i.test(said))
    return `${host} didn’t answer. Check that it’s on and that this computer can reach it.`;
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(said))
    return `${host}’s key isn’t the one this Mac knows. Connect to it once in Terminal to check it.`;
  const last = said.trim().split('\n').at(-1)?.trim();
  return last ? `${host}: ${last}` : `Couldn’t reach ${host}.`;
}

/** A machine not reached: why, in words, and what the person can do about a sign-in refused. */
class Failure extends Error {
  constructor(
    message: string,
    readonly needs: MachineView['needs'] = null,
  ) {
    super(message);
  }
}

/** What SSH said when it failed, as a failure. */
const refused = (said: string, host: string) => new Failure(sshWords(said, host), needsOf(said));

/** Runs a script on the machine with `sh`, with `input` on its input: what it printed. `keyFile` is the app's own key,
 *  offered where it is made. */
function run(host: string, keyFile: string, script: string, input?: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      SSH,
      [...SSH_OPTIONS, ...identityOptions(keyFile), host, `sh -c ${quote(script)}`],
      { timeout: 120_000, maxBuffer: 1 << 20, encoding: 'utf8' },
      (error, stdout, stderr) => (error ? reject(refused(stderr || error.message, host)) : resolve(stdout)),
    );
    child.stdin?.end(input);
  });
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port')),
      );
    });
  });
}

async function answers(url: string, token: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/v1/engine`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** What this app copies to a machine: its engine and its drivers, for a machine of this one's kind. */
export interface Runtime {
  engine: string;
  drivers: string;
}

/** Another machine, reached over SSH: connected, or connecting again, until it is removed. */
class Remote {
  state: MachineView['state'] = 'connecting';
  problem: string | null = null;
  needs: MachineView['needs'] = null;
  url: string | null = null;
  token: string | null = null;
  missing: string[] = [];
  private forward: ChildProcess | null = null;
  private timer: NodeJS.Timeout | undefined;
  private tries = 0;
  private ended = false;
  private connecting = false;

  constructor(
    readonly id: string,
    public name: string,
    readonly host: string,
    private readonly runtime: Runtime,
    private readonly keyFile: string,
    private readonly changed: () => void,
  ) {}

  view(): MachineView {
    return {
      id: this.id,
      name: this.name,
      kind: 'ssh',
      host: this.host,
      url: this.state === 'ready' ? this.url : null,
      state: this.state,
      problem: this.problem,
      needs: this.needs,
      missing: this.missing,
    };
  }

  /** Connects, and keeps the connection: looked at every while, connected again when it is lost. */
  async connect(): Promise<void> {
    if (this.connecting || this.ended) return;
    this.connecting = true;
    clearTimeout(this.timer);
    this.drop();
    this.set('connecting', null);
    try {
      const engine = await this.engine();
      const port = await freePort();
      const remotePort = new URL(engine.url).port;
      const forward = spawn(SSH, [
        ...SSH_OPTIONS,
        ...identityOptions(this.keyFile),
        '-N',
        '-o',
        'ExitOnForwardFailure=yes',
        '-L',
        `127.0.0.1:${port}:127.0.0.1:${remotePort}`,
        this.host,
      ]);
      let said = '';
      forward.stderr?.on('data', (chunk: Buffer) => {
        said = `${said}${chunk.toString()}`.slice(-2000);
      });
      this.forward = forward;
      forward.on('exit', () => {
        if (this.forward !== forward) return;
        this.forward = null;
        this.lost(said ? refused(said, this.host) : new Failure(`The connection to ${this.host} ended.`));
      });
      const url = `http://127.0.0.1:${port}`;
      const until = Date.now() + 15_000;
      while (!(await answers(url, engine.token))) {
        if (this.forward !== forward) throw refused(said, this.host);
        if (Date.now() > until) throw new Failure(`${this.host}’s engine didn’t answer through SSH.`);
        await wait(300);
      }
      this.url = url;
      this.token = engine.token;
      this.tries = 0;
      this.set('ready', null);
      this.timer = setInterval(() => void this.look(), LOOK_EVERY);
    } catch (error) {
      this.drop();
      this.lost(error instanceof Failure ? error : new Failure(`Couldn’t reach ${this.host}: ${String(error)}`));
    } finally {
      this.connecting = false;
    }
  }

  /** The engine running on the machine: the one there, else the app's copy, put there first when it's missing or
   *  another build, and started. */
  private async engine(): Promise<{ url: string; token: string }> {
    let probe = await this.probe();
    // The engine there fetches its own copy of each coding agent; what it can't do without is Node.js for the drivers.
    this.missing = probe.node ? [] : ['Node.js'];
    if (probe.alive && probe.engine) return probe.engine;
    // An engine from before `remote.json` is reached only with its owner's token, which this app never uses.
    if (probe.alive)
      throw new Failure(
        `${this.host} runs an older Murmello engine, which this Mac doesn’t reach. Stop it there, then connect again.`,
      );
    const same =
      (probe.os === 'Darwin' && process.platform === 'darwin') ||
      (probe.os === 'Linux' && process.platform === 'linux');
    const arch = probe.arch === 'aarch64' ? 'arm64' : probe.arch === 'x86_64' ? 'x64' : probe.arch;
    if (!same || arch !== process.arch)
      throw new Failure(
        `Murmello’s engine can’t be installed on ${probe.os} ${probe.arch} yet, only on a machine like this one.`,
      );
    if (probe.sum !== sha256(this.runtime.engine))
      await run(this.host, this.keyFile, put('murmello-engine', '755'), readFileSync(this.runtime.engine));
    if (probe.dsum !== sha256(this.runtime.drivers))
      await run(this.host, this.keyFile, put('drivers/main.mjs', '644'), readFileSync(this.runtime.drivers));
    await run(this.host, this.keyFile, START);
    const until = Date.now() + 20_000;
    while (Date.now() < until) {
      await wait(1_000);
      probe = await this.probe();
      if (probe.alive && probe.engine) return probe.engine;
    }
    throw new Failure(`The engine on ${this.host} didn’t start. Its log is in Murmello’s folder there.`);
  }

  private async probe(): Promise<Probe> {
    const said = await run(this.host, this.keyFile, PROBE);
    try {
      return JSON.parse(said.trim().split('\n').at(-1) ?? '') as Probe;
    } catch {
      throw new Failure(`${this.host} answered in a way Murmello doesn’t understand.`);
    }
  }

  /** Whether the engine still answers through the connection; when not, it is reached again. */
  private async look(): Promise<void> {
    if (this.connecting || this.state !== 'ready' || !this.url || !this.token) return;
    if (await answers(this.url, this.token)) return;
    this.drop();
    this.lost(new Failure(`${this.host}’s engine stopped answering.`));
  }

  /** Not reached: tried again after a while, unless it refused the sign-in, which only the person changes. */
  private lost(why: Failure): void {
    if (this.ended) return;
    clearInterval(this.timer);
    this.url = null;
    this.token = null;
    this.set('failed', why.message, why.needs);
    if (why.needs) return;
    this.tries += 1;
    this.timer = setTimeout(() => void this.connect(), Math.min(RETRY_AT_MOST, 2_000 * 2 ** Math.min(this.tries, 5)));
  }

  private drop(): void {
    const forward = this.forward;
    this.forward = null;
    forward?.kill();
  }

  private set(state: MachineView['state'], problem: string | null, needs: MachineView['needs'] = null): void {
    this.state = state;
    this.problem = problem;
    this.needs = needs;
    this.changed();
  }

  /** Ends the connection; the engine on the machine, and its agents, run on. */
  end(): void {
    this.ended = true;
    clearInterval(this.timer);
    clearTimeout(this.timer);
    this.drop();
  }
}

export class Machines {
  private kept: Kept;
  private readonly remotes = new Map<string, Remote>();
  private readonly listeners = new Set<(machines: MachineView[]) => void>();

  constructor(
    private readonly file: string,
    private readonly here: Engine,
    private readonly runtime: Runtime,
    private readonly hereName: string,
    /** Where the app's own SSH key is kept (`machine-key.ts`). */
    private readonly keyFile: string,
  ) {
    this.kept = this.read();
    for (const each of this.kept.ssh) this.remotes.set(each.id, this.remote(each.id, each.name, each.host));
    here.onChange(() => this.tell());
  }

  /** Connects to every machine added. */
  start(): void {
    for (const remote of this.remotes.values()) void remote.connect();
  }

  stop(): void {
    for (const remote of this.remotes.values()) remote.end();
  }

  list(): MachineView[] {
    const reach = this.here.current;
    return [
      {
        id: 'this',
        name: this.kept.thisName ?? this.hereName,
        kind: 'this',
        host: null,
        url: reach.url,
        state: reach.url ? 'ready' : reach.problem ? 'failed' : 'connecting',
        problem: reach.problem,
        needs: null,
        missing: [],
      },
      ...[...this.remotes.values()].map((remote) => remote.view()),
    ];
  }

  onChange(listener: (machines: MachineView[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The token for the engine at an address the page asks: this machine's owner token, or another machine's token for
   *  other computers, through its forwarded port. */
  tokenFor(url: string): string | null {
    const origin = originOf(url);
    if (!origin) return null;
    const here = this.here.announcedFor(origin);
    if (here) return here;
    for (const remote of this.remotes.values())
      if (remote.url && remote.token && originOf(remote.url) === origin) return remote.token;
    return null;
  }

  add(host: unknown, name: unknown): Outcome<MachineView> {
    const typed = typeof host === 'string' ? host.trim() : '';
    if (!isHost(typed)) return { failed: 'machine_host_invalid' };
    if (this.kept.ssh.some((each) => each.host === typed)) return { failed: 'machine_exists' };
    const id = `mch-${randomBytes(6).toString('hex')}`;
    const named = (typeof name === 'string' && nameOf(name)) || typed.replace(/^.*@/, '');
    this.kept.ssh.push({ id, name: named, host: typed });
    this.write();
    const remote = this.remote(id, named, typed);
    this.remotes.set(id, remote);
    void remote.connect();
    this.tell();
    return { done: remote.view() };
  }

  rename(id: unknown, name: unknown): Outcome {
    const named = typeof name === 'string' ? nameOf(name) : '';
    if (!named) return { failed: 'machine_name_invalid' };
    if (id === 'this') this.kept.thisName = named;
    else {
      const kept = this.kept.ssh.find((each) => each.id === id);
      const remote = typeof id === 'string' ? this.remotes.get(id) : undefined;
      if (!kept || !remote) return { failed: 'machine_not_found' };
      kept.name = named;
      remote.name = named;
    }
    this.write();
    this.tell();
    return { done: null };
  }

  remove(id: unknown): Outcome {
    const remote = typeof id === 'string' ? this.remotes.get(id) : undefined;
    if (!remote) return { failed: 'machine_not_found' };
    remote.end();
    this.remotes.delete(remote.id);
    this.kept.ssh = this.kept.ssh.filter((each) => each.id !== remote.id);
    this.write();
    this.tell();
    return { done: null };
  }

  retry(id: unknown): void {
    const remote = typeof id === 'string' ? this.remotes.get(id) : undefined;
    void remote?.connect();
  }

  /** This computer's public key, as the line a machine's `authorized_keys` takes: made first where there is none. */
  async key(): Promise<Outcome<string>> {
    try {
      return { done: await ownKey(this.keyFile, `Murmello on ${this.kept.thisName ?? this.hereName}`) };
    } catch {
      return { failed: 'machine_key_failed' };
    }
  }

  /** Signs in to a machine once with the person's password there, to add this computer's key to it, then connects
   *  with the key. The password is used for that one sign-in and not kept. */
  async signIn(id: unknown, password: unknown): Promise<Outcome> {
    const remote = typeof id === 'string' ? this.remotes.get(id) : undefined;
    if (!remote) return { failed: 'machine_not_found' };
    if (typeof password !== 'string' || !password) return { failed: 'machine_password_refused' };
    if (process.platform === 'win32') return { failed: 'machine_sign_in_failed' };
    const key = await this.key();
    if ('failed' in key) return key;
    const said = await installKey(SSH, remote.host, key.done, password);
    if (said !== null) {
      console.error(`murmello: the sign-in to ${remote.host} failed: ${said.split('\n').at(-1) ?? ''}`);
      return { failed: /Permission denied/i.test(said) ? 'machine_password_refused' : 'machine_sign_in_failed' };
    }
    void remote.connect();
    return { done: null };
  }

  private remote(id: string, name: string, host: string): Remote {
    return new Remote(id, name, host, this.runtime, this.keyFile, () => this.tell());
  }

  private tell(): void {
    const now = this.list();
    for (const listener of [...this.listeners]) listener(now);
  }

  private read(): Kept {
    try {
      const said = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Kept>;
      return {
        ...(typeof said.thisName === 'string' ? { thisName: said.thisName } : {}),
        ssh: Array.isArray(said.ssh)
          ? said.ssh.filter(
              (each) => typeof each?.id === 'string' && typeof each.name === 'string' && typeof each.host === 'string',
            )
          : [],
      };
    } catch {
      return { ssh: [] };
    }
  }

  private write(): void {
    writeFileSync(this.file, JSON.stringify(this.kept, null, 2), { mode: 0o600 });
  }
}

function originOf(url: string): string | null {
  try {
    return new URL(url.replace(/^ws/, 'http')).origin;
  } catch {
    return null;
  }
}
