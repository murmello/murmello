import { lookup } from 'node:dns/promises';
import { once } from 'node:events';
import { connect, createServer, type Server, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream';
import { type Session, session, type WebContents } from 'electron';
import { createWebSocketStream, WebSocket } from 'ws';

export interface Reached {
  url: string;
  token: string;
}

interface Space {
  session: Session;
  server: Server;
  sockets: Set<Socket>;
  agents: Set<string>;
  pages: Set<WebContents>;
  asked: number;
  timer?: NodeJS.Timeout;
}

const PREFIX = 'persist:agent-web-';
const ANSWERS_WITHIN = 15_000;
const ATTACHES_WITHIN = 10_000;
const SOCKS = 5;
const CONNECT = 1;
const IPV4 = 1;
const NAME = 3;
const IPV6 = 4;
const DONE = 0;
const NOT_ALLOWED = 2;
const UNREACHABLE = 4;
const REFUSED = 5;

class Denied extends Error {
  constructor(readonly code: number) {
    super(`refused with ${code}`);
  }
}

export const partitionOf = (machine: string) => `${PREFIX}${machine}`;
export const isFarPartition = (partition: string) => partition.startsWith(PREFIX);

const isHere = (host: string) =>
  host === 'localhost' ||
  host.endsWith('.localhost') ||
  /^(127|0)\./.test(host) ||
  /^(::|::1|::ffff:(127|0)\..*|::ffff:7f[0-9a-f]{2}:.*|::ffff:0:.*)$/.test(host);

async function take(socket: Socket, size: number): Promise<Buffer> {
  for (;;) {
    const bytes = socket.read(size) as Buffer | null;
    if (bytes?.length === size) return bytes;
    if (bytes || socket.readableEnded || socket.destroyed) throw new Denied(NOT_ALLOWED);
    await once(socket, 'readable', { signal: AbortSignal.timeout(ANSWERS_WITHIN) });
  }
}

async function wanted(socket: Socket): Promise<{ host: string; port: number }> {
  const [version, methods] = await take(socket, 2);
  if (version !== SOCKS || !methods) throw new Denied(NOT_ALLOWED);
  await take(socket, methods);
  socket.write(Buffer.from([SOCKS, 0]));
  const [, command, , kind] = await take(socket, 4);
  if (command !== CONNECT) throw new Denied(NOT_ALLOWED);
  let host: string;
  if (kind === IPV4) host = [...(await take(socket, 4))].join('.');
  else if (kind === NAME) host = (await take(socket, (await take(socket, 1))[0] ?? 0)).toString('latin1');
  else if (kind === IPV6) {
    const groups = (await take(socket, 16)).toString('hex').match(/.{4}/g) ?? [];
    host = new URL(`http://[${groups.join(':')}]/`).hostname.slice(1, -1);
  } else throw new Denied(NOT_ALLOWED);
  return { host: host.toLowerCase().replace(/\.$/, ''), port: (await take(socket, 2)).readUInt16BE() };
}

function saysConnected(said: string): boolean {
  try {
    return (JSON.parse(said) as { type?: string }).type === 'connected';
  } catch {
    return false;
  }
}

function farPort(reached: Reached, agent: string, port: number): Promise<Duplex> {
  const url = `${reached.url.replace(/^http/, 'ws')}/v1/agents/${encodeURIComponent(agent)}/ports/${port}/stream`;
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, {
      headers: { Authorization: `Bearer ${reached.token}` },
      handshakeTimeout: ANSWERS_WITHIN,
      perMessageDeflate: false,
    });
    socket.on('error', () => reject(new Denied(UNREACHABLE)));
    socket.once('close', () => reject(new Denied(REFUSED)));
    socket.once('message', (said, binary) => {
      if (binary || !saysConnected(String(said))) {
        socket.close();
        reject(new Denied(REFUSED));
      } else {
        const stream = createWebSocketStream(socket);
        stream.on('error', () => stream.destroy());
        resolve(stream);
      }
    });
  });
}

async function opened(host: string, port: number): Promise<Socket> {
  const socket = connect({ host, port });
  socket.on('error', () => socket.destroy());
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(ANSWERS_WITHIN) });
    return socket;
  } catch {
    socket.destroy();
    throw new Denied(UNREACHABLE);
  }
}

async function outside(host: string, port: number): Promise<Socket> {
  const found = await lookup(host, { all: true }).catch(() => []);
  if (found.some((each) => isHere(each.address))) throw new Denied(NOT_ALLOWED);
  const name = host.includes(':') ? `[${host}]` : host;
  const through = await session.defaultSession.resolveProxy(`https://${name}:${port}/`);
  const proxy = /^PROXY (.+):(\d+)/.exec(through);
  if (proxy?.[1]) {
    const socket = await opened(proxy[1].replace(/^\[|\]$/g, ''), Number(proxy[2]));
    socket.write(`CONNECT ${name}:${port} HTTP/1.1\r\nHost: ${name}:${port}\r\n\r\n`);
    let said = '';
    while (!said.endsWith('\r\n\r\n') && said.length < 16_384) said += (await take(socket, 1)).toString('latin1');
    if (/^HTTP\/1\.\d 200/.test(said)) return socket;
    socket.destroy();
    throw new Denied(REFUSED);
  }
  const address = found[0]?.address;
  if (!address) throw new Denied(UNREACHABLE);
  return opened(address, port);
}

export class Previews {
  private readonly spaces = new Map<string, Space>();
  private readonly starting = new Map<string, Promise<Space>>();

  constructor(private readonly reach: (machine: string) => Reached | null) {}

  async open(machine: string, agent: string): Promise<string> {
    const space = this.spaces.get(machine) ?? (await this.started(machine));
    space.agents.delete(agent);
    space.agents.add(agent);
    space.asked = Date.now();
    this.sweepLater(machine, space);
    return partitionOf(machine);
  }

  isOpen(partition: string): boolean {
    return this.spaces.has(partition.slice(PREFIX.length));
  }

  attach(page: WebContents): void {
    for (const [machine, space] of this.spaces) {
      if (page.session !== space.session) continue;
      space.pages.add(page);
      page.once('destroyed', () => {
        space.pages.delete(page);
        this.sweepLater(machine, space);
      });
    }
  }

  close(): void {
    for (const [machine, space] of this.spaces) this.end(machine, space);
  }

  private started(machine: string): Promise<Space> {
    const now = this.starting.get(machine);
    if (now) return now;
    const made = this.start(machine).finally(() => this.starting.delete(machine));
    this.starting.set(machine, made);
    return made;
  }

  private async start(machine: string): Promise<Space> {
    const sockets = new Set<Socket>();
    const agents = new Set<string>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.once('close', () => sockets.delete(socket));
      void this.carry(machine, agents, socket);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address !== 'object') throw new Error('no port to listen on');
    const own = session.fromPartition(partitionOf(machine));
    await own.setProxy({
      mode: 'fixed_servers',
      proxyRules: `socks5://127.0.0.1:${address.port}`,
      proxyBypassRules: '<-loopback>',
    });
    const space: Space = { session: own, server, sockets, agents, pages: new Set(), asked: Date.now() };
    this.spaces.set(machine, space);
    return space;
  }

  private sweepLater(machine: string, space: Space): void {
    clearTimeout(space.timer);
    if (space.pages.size) return;
    const left = space.asked + ATTACHES_WITHIN - Date.now();
    if (left <= 0) this.end(machine, space);
    else space.timer = setTimeout(() => this.sweepLater(machine, space), left);
  }

  private end(machine: string, space: Space): void {
    clearTimeout(space.timer);
    if (this.spaces.get(machine) === space) this.spaces.delete(machine);
    space.server.close();
    for (const socket of space.sockets) socket.destroy();
  }

  private async carry(machine: string, agents: Set<string>, socket: Socket): Promise<void> {
    const answer = (code: number) => Buffer.from([SOCKS, code, 0, IPV4, 0, 0, 0, 0, 0, 0]);
    try {
      const { host, port } = await wanted(socket);
      const far = isHere(host) ? await this.toMachine(machine, agents, port) : await outside(host, port);
      if (socket.destroyed) {
        far.destroy();
        return;
      }
      socket.write(answer(DONE));
      pipeline(socket, far, socket, () => {
        far.destroy();
        socket.destroy();
      });
    } catch (error) {
      if (!socket.destroyed) socket.end(answer(error instanceof Denied ? error.code : REFUSED));
    }
  }

  private async toMachine(machine: string, agents: Set<string>, port: number): Promise<Duplex> {
    const reached = this.reach(machine);
    if (!reached) throw new Denied(UNREACHABLE);
    let why: unknown = new Denied(REFUSED);
    for (const agent of [...agents].reverse()) {
      try {
        return await farPort(reached, agent, port);
      } catch (error) {
        why = error;
      }
    }
    throw why;
  }
}
