/**
 * This machine's engine, for the app: found where it said it listens (`engine.json` in its data folder), or started
 * when nothing answers there, in a process of its own that outlives the app, so closing the window never stops an agent.
 * It is looked at every few seconds and started again if it stopped; the page is told each time its address changes.
 *
 * The page reaches an engine at its loopback address directly, and never holds its token: every request the app's
 * session sends to one (WebSockets included) is given the token on its way out, and every answer the headers a page
 * from another origin needs to read it (`serveEngines`).
 */

import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Session } from 'electron';
import type { EngineReach } from './bridge.ts';

/** What the engine writes for the apps: its address and token, and its process. */
interface Announced {
  url: string;
  token: string;
  pid: number;
}

/** A tool server the engine gives its agents beside their coding agent's own: its address, and the headers that
 *  carry the person's key to it. */
export interface ToolServer {
  name: string;
  url: string;
  headers: Record<string, string>;
}

/** How often the engine is looked at, and how long a start is waited for. */
const LOOK_EVERY = 3_000;
const START_WITHIN = 20_000;

export interface EngineOptions {
  /** The engine's program. */
  program: string;
  /** Its data folder: where `engine.json` is. */
  data: string;
  /** What it is started with beyond the app's own environment. */
  environment: Record<string, string>;
}

export class Engine {
  private announced: Announced | null = null;
  private reach: EngineReach = { url: null, problem: null };
  private readonly listeners = new Set<(reach: EngineReach) => void>();
  private starting: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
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

  /** Finds the engine, starting it where nothing answers, and keeps looking at it until `stop`. */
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

  private tell(reach: EngineReach) {
    if (reach.url === this.reach.url && reach.problem === this.reach.problem) return;
    this.reach = reach;
    for (const listener of [...this.listeners]) listener(reach);
  }

  private read(): Announced | null {
    try {
      const said = JSON.parse(readFileSync(path.join(this.options.data, 'engine.json'), 'utf8')) as Partial<Announced>;
      return typeof said.url === 'string' && typeof said.token === 'string' && typeof said.pid === 'number'
        ? (said as Announced)
        : null;
    } catch {
      return null;
    }
  }

  /** Whether the engine announced answers, with its token. */
  private async answers(engine: Announced): Promise<boolean> {
    try {
      const response = await fetch(`${engine.url}/v1/engine`, {
        headers: { Authorization: `Bearer ${engine.token}` },
        signal: AbortSignal.timeout(2_000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private async look(): Promise<void> {
    if (this.starting) return this.starting;
    const engine = this.read();
    if (engine && (await this.answers(engine))) {
      this.announced = engine;
      this.tell({ url: engine.url, problem: null });
      this.tellServers();
      return;
    }
    this.starting = this.launch().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  /** Starts the engine in a process of its own, and waits until it answers at the address it announces. */
  private async launch(): Promise<void> {
    const before = this.read();
    mkdirSync(this.options.data, { recursive: true });
    try {
      const log = openSync(path.join(this.options.data, 'engine.log'), 'a');
      const child = spawn(this.options.program, [], {
        detached: true,
        stdio: ['ignore', log, log],
        env: { ...process.env, ...this.options.environment, MURMELLO_ENGINE_DATA: this.options.data },
      });
      child.on('error', () => {});
      child.unref();
    } catch (error) {
      this.tell({
        url: null,
        problem: `Murmello’s engine couldn’t start: ${error instanceof Error ? error.message : String(error)}`,
      });
      return;
    }
    const until = Date.now() + START_WITHIN;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const engine = this.read();
      if (engine && engine.pid !== before?.pid && (await this.answers(engine))) {
        this.announced = engine;
        this.tell({ url: engine.url, problem: null });
        this.tellServers();
        return;
      }
    }
    this.tell({ url: null, problem: `Murmello’s engine didn’t start. Its log is in ${this.options.data}.` });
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
