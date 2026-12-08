import type { Port } from './web.ts';

// The dev servers an agent runs: the ports its processes listen on (`GET …/ports`), up to two as chips in the line under
// the page's box, each opened in the page's Web tab.

/** The most the line shows; the rest are in the Web tab's own list. */
export const shown = 2;
/** How often they are read again while the agent runs. */
export const every = 15_000;
/** Ports the line leaves out: what a person never wants opened (databases, debuggers). */
export const unwanted = new Set([5432, 3306, 6379, 27017, 9229, 9222]);
export const worth = (ports: readonly Port[]) => ports.filter((port) => !unwanted.has(port.port));

export const words = {
  /** "localhost:5173", as the Web tab's address bar says it. */
  address: (port: number) => `localhost:${port}`,
  /** The chip: ":5173". */
  chip: (port: Port) => `:${port.port}`,
  /** Its hover: what listens and where it opens. */
  help: (port: Port) =>
    `${port.process ? `${port.process} on port ${port.port}` : `Port ${port.port}`}. Opens in the Web tab.`,
};

// A port asked to open, for the Web panel to take when it is drawn (it may not be open yet): one per agent, the latest.
const asked = new Map<string, number>();
const listeners = new Set<() => void>();
export const opening = {
  ask(agent: string, port: number) {
    asked.set(agent, port);
    for (const listener of [...listeners]) listener();
  },
  /** The port asked for this agent, taken (asked once, opened once). */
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
