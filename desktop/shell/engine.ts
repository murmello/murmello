import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type EngineAnnounced, engineCommand } from '@murmello/contract/command';
import { type ContractVersion, contractName, contractVersion, engineFit } from '@murmello/contract/version';
import type { Session } from 'electron';
import type { EngineReach, NetworkCheck, Outcome } from './bridge.ts';

export interface ToolServer {
  name: string;
  url: string;
  headers: Record<string, string>;
}

const LOOK_EVERY = 3_000;
const ANSWERS_WITHIN = 15_000;
const CHECKS_WITHIN = 120_000;
const RETRY_AT_MOST = 60_000;

export interface EngineOptions {
  command: string;
  data: string;
  environment: NodeJS.ProcessEnv;
  release: string | null;
}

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

function takesCommands(program: string): boolean {
  try {
    return readFileSync(program).includes('murmello engine start');
  } catch {
    return false;
  }
}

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
  private busy: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  private failures = 0;
  private notBefore = 0;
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

  async start(): Promise<EngineReach> {
    await this.look();
    this.timer = setInterval(() => void this.look(), LOOK_EVERY);
    return this.reach;
  }

  stop(): void {
    clearInterval(this.timer);
  }

  giveToolServers(servers: ToolServer[]): void {
    this.servers = servers;
    this.tellServers();
  }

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
        if (response.status < 500) this.told = { pid: engine.pid, said };
      } catch {}
    });
  }

  announcedFor(origin: string): string | null {
    const engine = this.announced;
    return engine && sameOrigin(origin, engine.url) ? engine.token : null;
  }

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

  checkNetwork(): Promise<Outcome<NetworkCheck[]>> {
    const { command, environment: env } = this.options;
    return new Promise((resolve) => {
      execFile(command, ['doctor', '--json'], { env, timeout: CHECKS_WITHIN, encoding: 'utf8' }, (_error, said) => {
        try {
          const { checks } = JSON.parse(said) as { checks?: NetworkCheck[] };
          resolve(Array.isArray(checks) ? { done: checks } : { failed: 'network_check_failed' });
        } catch {
          resolve({ failed: 'network_check_failed' });
        }
      });
    });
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

  private unbuilt(): string | null {
    const build = this.options.command;
    if (!existsSync(build)) return `its build is missing (${build}). Build it in the engine’s checkout.`;
    return takesCommands(build)
      ? null
      : `its build (${build}) doesn’t take this app’s commands. Build it again in the engine’s checkout.`;
  }

  private command(what: 'start' | 'restart'): Promise<string | null> {
    return ran(this.options.command, [...engineCommand[what]], this.options.environment, 60_000);
  }

  private install(release: string): Promise<string | null> {
    return ran('/bin/sh', [path.join(release, 'install.sh'), release], this.options.environment, 120_000);
  }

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
    callback(
      details.method === 'OPTIONS'
        ? { responseHeaders: headers, statusLine: 'HTTP/1.1 204 No Content' }
        : { responseHeaders: headers },
    );
  });
}
