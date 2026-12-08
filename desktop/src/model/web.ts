/** A port an agent's machine listens on, and the program listening where its machine says. */
export interface Port {
  port: number;
  process?: string;
}

/** An agent's pages in a browser of this app's own, where a source can show them. localhost in a Web tab is this
 *  machine, so an agent's own pages show only where its machine is this one. */
export interface BrowserSource {
  /** Why the agent's own pages (localhost on its machine) can't be shown here, in words; null where they can. */
  unreachable(agent: string): string | null;
  /** A page in the person's own browser. */
  outside(url: string): void;
}
