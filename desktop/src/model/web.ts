export interface Port {
  port: number;
  process?: string;
}

export interface BrowserSource {
  unreachable(agent: string): string | null;
  outside(url: string): void;
}
