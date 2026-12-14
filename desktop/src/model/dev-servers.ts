import type { Port } from './web.ts';

export const shown = 2;
export const every = 15_000;
export const unwanted = new Set([5432, 3306, 6379, 27017, 9229, 9222]);
export const worth = (ports: readonly Port[]) => ports.filter((port) => !unwanted.has(port.port));

export const words = {
  address: (port: number) => `localhost:${port}`,
  chip: (port: Port) => `:${port.port}`,
  help: (port: Port) =>
    `${port.process ? `${port.process} on port ${port.port}` : `Port ${port.port}`}. Opens in the Web tab.`,
};

const asked = new Map<string, number>();
const listeners = new Set<() => void>();
export const opening = {
  ask(agent: string, port: number) {
    asked.set(agent, port);
    for (const listener of [...listeners]) listener();
  },
  take(agent: string) {
    const port = asked.get(agent);
    asked.delete(agent);
    return port;
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
