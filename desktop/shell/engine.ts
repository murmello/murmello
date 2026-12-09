/**
 * This machine's engine, as the app uses it: a program of its own, which the app reaches as any other client does.
 *
 * The app finds the engine where it said it listens (`engine.json` in its data folder), and checks the contract it
 * speaks before using it (`engineFit`): one too old or too new is said so, in words, and left alone. Where none
 * answers, the app starts it through the engine's own command (`murmello engine start`), which leaves it running in
 * a process of its own that outlives the app, so closing the window never stops an agent. Where that command isn't
 * installed, the app installs the release it carries, by the release's own installer: the same way a person installs
 * the engine without the app. Nobody supervises the engine: the app looks every few seconds and starts it again when
 * it is gone, waiting longer after each start that failed.
 *
 * A run from the sources has no release to install: its command is the build in the engine's own checkout, pointed
 * at a data folder of its own, and an engine installed for the person is never looked at.
 *
 * The page reaches an engine at its loopback address directly, and never holds its token: every request the app's
 * session sends to one (WebSockets included) is given the token on its way out, and every answer the headers a page
 * from another origin needs to read it (`serveEngines`).
 */

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type EngineAnnounced, engineCommand } from '@murmello/contract/command';
import { type ContractVersion, contractName, contractVersion, engineFit } from '@murmello/contract/version';
import type { Session } from 'electron';
import type { EngineReach, Outcome } from './bridge.ts';

/** A tool server the engine gives its agents beside their coding agent's own: its address, and the headers that
 *  carry the person's key to it. */
export interface ToolServer {
  name: string;
  url: string;
  headers: Record<string, string>;
}

/** How often the engine is looked at; how long it is given to answer once started; how long a start that failed is
 *  left before the next, at most. */
const LOOK_EVERY = 3_000;
const ANSWERS_WITHIN = 15_000;
const RETRY_AT_MOST = 60_000;

export interface EngineOptions {
  /** The command that operates the engine (`murmello`): the one installed for the person, or a build from the
   *  sources. */
  command: string;
  /** The engine's data folder: where it writes `engine.json`. */
  data: string;
  /** The environment the command is run in. */
  environment: NodeJS.ProcessEnv;
  /** The release the app carries (`release.json`, its archives, `install.sh`): installed where the command is missing,
   *  and when the person asks for this machine's engine to be updated. Null for a run from the sources, which never
   *  installs one. */
  release: string | null;
}

/** Why an engine that answers isn't used: the contract it speaks against the one this app was built on. */
export function unfitWords(
  whose: string,
  speaks: ContractVersion | undefined,
  fit: 'engine_too_old' | 'engine_too_new',
) {
  const needs = contractName(contractVersion);
  const said = speaks ? `speaks contract ${contractName(speaks)}` : 'states no contract';
  return fit === 'engine_too_old'
    ? `${whose} engine is older than this app needs: it ${said}, and the app needs ${needs}. Update the engine.`
    : `${whose} engine is newer than this app understands: it ${said}, and the app knows ${needs}. Update Murmello.`;
}

/** Whether a file is the engine's program as this app calls it: it carries the usage of the commands. A build that
 *  doesn't know `engine start` would do something else with those words, so one is never run. */
function takesCommands(program: string): boolean {
  try {
    return readFileSync(program).includes('murmello engine start');
  } catch {
    return false;
  }
}

/** Runs a program to its end: null when it succeeded, else what it said last, in a line. */
export function ran(program: string, args: string[], env: NodeJS.ProcessEnv, within: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(program, args, { env, timeout: within, encoding: 'utf8' }, (error, _stdout, stderr) => {
      if (!error) return resolve(null);
      const last = stderr.trim().split('\n').at(-1)?.trim();
      resolve((last || error.message).replace(/^murmello(-engine)?: /, ''));
    });
  });
}

export class Engine {
  private announced: EngineAnnounced | null = null;
  private reach: EngineReach = { url: null, problem: null, needs: null };
  private readonly listeners = new Set<(reach: EngineReach) => void>();
  /** A start, an install or an update under way: one at a time. */
  private busy: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  /** How many starts failed in a row, and when the next may be tried. */
  private failures = 0;
  private notBefore = 0;
  /** The tool servers the engine is kept told of, and the engine process last told, with what it was told. */
  private servers: ToolServer[] | null = null;
  private told: { pid: number; said: string } | null = null;
  private telling: Promise<void> = Promise.resolve();

  constructor(private readonly options: EngineOptions) {}

  get current(): EngineReach {
    return this.reach;
  }

  onChange(listener: (reach: EngineReach) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Finds the engine, starting it where none answers, and keeps looking at it until `stop`. */
  async start(): Promise<EngineReach> {
    await this.look();
    this.timer = setInterval(() => void this.look(), LOOK_EVERY);
    return this.reach;
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /**
   * Keeps the engine told of the tool servers its agents are given (`PUT /v1/tool-servers`): now, and again whenever
   * an engine is found that hasn't been told these. It holds them in memory, so one started anew holds none.
   */
  giveToolServers(servers: ToolServer[]): void {
    this.servers = servers;
    this.tellServers();
  }

  /** One telling at a time, so the engine ends up with the latest. */
  private tellServers(): void {
    this.telling = this.telling.then(async () => {
      const engine = this.announced;
      const servers = this.servers;
      if (!engine || !servers) return;
      const said = JSON.stringify(servers);
      if (this.told?.pid === engine.pid && this.told.said === said) return;
      try {
        const response = await fetch(`${engine.url}/v1/tool-servers`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${engine.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ servers }),
          signal: AbortSignal.timeout(5_000),
        });
        // An engine that refuses them isn't asked again until they change; one that failed is, at the next look.
        if (response.status < 500) this.told = { pid: engine.pid, said };
      } catch {
        // Not reached: told at the next look.
      }
    });
  }

  /** This engine's token, when `origin` is its address. */
  announcedFor(origin: string): string | null {
    const engine = this.announced;
    return engine && sameOrigin(origin, engine.url) ? engine.token : null;
  }

  /**
   * Puts the release this app carries in place of this machine's engine, at the person's word, and has the engine
   * run it: the release's installer restarts a running engine onto it. A run from the sources carries none, and
   * restarts the engine onto the build in its checkout as it is now. What the engine's agents run goes on through
   * either. Refused `engine_update_failed`, with why as this machine's problem.
   */
  async update(): Promise<Outcome> {
    while (this.busy) await this.busy;
    const work = (async () => {
      const failed = this.options.release
        ? await this.install(this.options.release)
        : (this.unbuilt() ?? (await this.command('restart')));
      this.failures = 0;
      this.notBefore = 0;
      if (failed === null) await this.found();
      else this.tell({ url: null, problem: `Murmello’s engine couldn’t be updated: ${failed}`, needs: 'engine' });
      return failed;
    })();
    this.busy = work.then(
      () => {
        this.busy = null;
      },
      () => {
        this.busy = null;
      },
    );
    return (await work) === null ? { done: null } : { failed: 'engine_update_failed' };
  }

  private tell(reach: EngineReach) {
    if (reach.url === this.reach.url && reach.problem === this.reach.problem && reach.needs === this.reach.needs)
      return;
    this.reach = reach;
    for (const listener of [...this.listeners]) listener(reach);
  }

  private read(): EngineAnnounced | null {
    try {
      const said = JSON.parse(
        readFileSync(path.join(this.options.data, 'engine.json'), 'utf8'),
      ) as Partial<EngineAnnounced>;
      return typeof said.url === 'string' && typeof said.token === 'string' && typeof said.pid === 'number'
        ? (said as EngineAnnounced)
        : null;
    } catch {
      return null;
    }
  }

  /** What the engine announced says of itself, asked with its token; null when it doesn't answer. */
  private async describe(engine: EngineAnnounced): Promise<{ contract?: ContractVersion } | null> {
    try {
      const response = await fetch(`${engine.url}/v1/engine`, {
        headers: { Authorization: `Bearer ${engine.token}` },
        signal: AbortSignal.timeout(2_000),
      });
      return response.ok ? ((await response.json()) as { contract?: ContractVersion }) : null;
    } catch {
      return null;
    }
  }

  /** Looks for the engine where it announced itself: whether one answers. One that fits is the page's from now on;
   *  one that doesn't is said so, and not used. */
  private async found(): Promise<boolean> {
    const engine = this.read();
    const said = engine ? await this.describe(engine) : null;
    if (!engine || !said) return false;
    const fit = engineFit(said.contract);
    if (fit === 'fits') {
      this.announced = engine;
      this.tell({ url: engine.url, problem: null, needs: null });
      this.tellServers();
    } else {
      this.announced = null;
      this.tell({
        url: null,
        problem: unfitWords('This machine’s', said.contract, fit),
        needs: fit === 'engine_too_old' ? 'engine' : null,
      });
    }
    return true;
  }

  private async look(): Promise<void> {
    if (this.busy) return this.busy;
    if (await this.found()) return;
    if (Date.now() < this.notBefore) return;
    this.busy = this.launch().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  /** Why a run from the sources has no engine to run: its build is missing, or doesn't take the commands this app
   *  gives it. Null when it has one. */
  private unbuilt(): string | null {
    const build = this.options.command;
    if (!existsSync(build)) return `its build is missing (${build}). Build it in the engine’s checkout.`;
    return takesCommands(build)
      ? null
      : `its build (${build}) doesn’t take this app’s commands. Build it again in the engine’s checkout.`;
  }

  /** `murmello engine <what>`: null when it was done, else why not. */
  private command(what: 'start' | 'restart'): Promise<string | null> {
    return ran(this.options.command, [...engineCommand[what]], this.options.environment, 60_000);
  }

  /** Installs a release for the person by its own installer, as they would by hand: null when done, else why not. */
  private install(release: string): Promise<string | null> {
    return ran('/bin/sh', [path.join(release, 'install.sh'), release], this.options.environment, 120_000);
  }

  /** Starts the engine through its own command, installing it first where it isn't, and waits until it answers. */
  private async launch(): Promise<void> {
    const failed = (problem: string) => {
      this.failures += 1;
      this.notBefore = Date.now() + Math.min(RETRY_AT_MOST, LOOK_EVERY * 2 ** Math.min(this.failures, 5));
      this.tell({ url: null, problem, needs: null });
    };
    if (!this.options.release) {
      const why = this.unbuilt();
      if (why !== null) return failed(`Murmello’s engine can’t start: ${why}`);
    } else if (!existsSync(this.options.command)) {
      const why = await this.install(this.options.release);
      if (why !== null) return failed(`Murmello’s engine couldn’t be installed: ${why}`);
    }
    const why = await this.command('start');
    if (why !== null) return failed(`Murmello’s engine couldn’t start: ${why}`);
    // The command returns once the engine listens; its first answer comes a moment after.
    const until = Date.now() + ANSWERS_WITHIN;
    while (!(await this.found())) {
      if (Date.now() > until)
        return failed(`Murmello’s engine didn’t answer. Its log is engine.log in ${this.options.data}.`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    this.failures = 0;
  }
}

function sameOrigin(url: string, engine: string): boolean {
  try {
    const asked = new URL(url);
    const own = new URL(engine);
    return asked.hostname === own.hostname && asked.port === own.port;
  } catch {
    return false;
  }
}

/**
 * Adds an engine's token to the session's requests to it, this machine's or another's through its forwarded port
 * (`tokenFor`), and lets the app's page read their answers.
 */
export function serveEngines(session: Session, pageOrigin: string, tokenFor: (url: string) => string | null): void {
  const engines = { urls: ['http://127.0.0.1/*', 'ws://127.0.0.1/*'] };
  session.webRequest.onBeforeSendHeaders(engines, (details, callback) => {
    const token = tokenFor(details.url);
    if (token) details.requestHeaders.Authorization = `Bearer ${token}`;
    callback({ requestHeaders: details.requestHeaders });
  });
  session.webRequest.onHeadersReceived(engines, (details, callback) => {
    if (!tokenFor(details.url)) return callback({});
    const headers = { ...details.responseHeaders };
    headers['Access-Control-Allow-Origin'] = [pageOrigin];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE'];
    headers['Access-Control-Allow-Headers'] = ['content-type'];
    headers['Access-Control-Expose-Headers'] = ['content-disposition, content-length'];
    // A page's own question before a request (CORS preflight) is answered here: the engine has no route for it.
    callback(
      details.method === 'OPTIONS'
        ? { responseHeaders: headers, statusLine: 'HTTP/1.1 204 No Content' }
        : { responseHeaders: headers },
    );
  });
}
