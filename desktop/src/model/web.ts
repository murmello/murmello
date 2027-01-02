export interface Port {
  port: number;
  process?: string;
}

export interface BrowserSource {
  elsewhere(agent: string): string | null;
  partition(agent: string): Promise<string>;
  outside(url: string): void;
}
