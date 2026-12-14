import { createStore } from './store.ts';
import { ui } from './ui.ts';

export interface Quote {
  id: string;
  text: string;
  note: string;
}

export const quotes = createStore<Record<string, Quote[]>>({});

export function addQuote(agent: string, text: string, note: string): void {
  const quote = { id: Math.random().toString(36).slice(2), text: text.trim(), note: note.trim() };
  quotes.set((all) => ({ ...all, [agent]: [...(all[agent] ?? []), quote] }));
  ui.set((state) => ({ ...state, replyAsked: state.replyAsked + 1 }));
}

export const removeQuote = (agent: string, id: string) =>
  quotes.set((all) => ({ ...all, [agent]: (all[agent] ?? []).filter((each) => each.id !== id) }));

export const clearQuotes = (agent: string) => quotes.set((all) => (all[agent]?.length ? { ...all, [agent]: [] } : all));

export function withQuotes(message: string, list: readonly Quote[]): string {
  const blocks = list.map((quote) => {
    const quoted = quote.text
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    return quote.note ? `${quoted}\n\n${quote.note}` : quoted;
  });
  return [...blocks, message.trim()].filter(Boolean).join('\n\n');
}
