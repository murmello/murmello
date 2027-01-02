export interface CountedDay {
  day: string;
  sessions: number;
  sandboxed: number;
}

export interface Counts {
  on: boolean;
  since: string | null;
  to: string;
  waiting: CountedDay[];
  sent: CountedDay[];
}

export interface CountsSource {
  read(): Promise<Counts | null>;
  turn(on: boolean): Promise<Counts | null>;
}
