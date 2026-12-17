export const AGENT_TERMINAL = 'agent';

const waiting = new Map<string, string>();

export function keepFirstWords(agent: string, words: string): void {
  waiting.set(agent, words);
}

export function takeFirstWords(agent: string): string | null {
  const words = waiting.get(agent) ?? null;
  waiting.delete(agent);
  return words;
}

type Speak = (words: string, submit: boolean) => void;

const speakers = new Map<string, Speak>();

export function listenFor(agent: string, speak: Speak): () => void {
  speakers.set(agent, speak);
  return () => {
    if (speakers.get(agent) === speak) speakers.delete(agent);
  };
}

export function sayTo(agent: string, words: string): void {
  const speak = speakers.get(agent);
  if (speak) speak(words, true);
  else keepFirstWords(agent, words);
}
