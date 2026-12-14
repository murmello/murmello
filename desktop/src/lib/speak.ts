import { createStore, useStore } from '../model/store.ts';

const LONGEST = 220;

const speaking = createStore<string | null>(null);
let reading = 0;

const voice = (): SpeechSynthesis | null => (typeof window !== 'undefined' && window.speechSynthesis) || null;

export const canSpeak = (): boolean => voice() !== null && typeof SpeechSynthesisUtterance === 'function';

export const useSpeaking = (id: string): boolean => useStore(speaking, (now) => now === id);

export function plainWords(markdown: string): string {
  return markdown
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '\nCode block.\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/^[ \t]*\[[^\]]+\]:[ \t]*\S+.*$/gm, '')
    .replace(/<https?:\/\/[^>]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>+[ \t]?/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(/^[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*:?-*:?[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ', ')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?!\s)([^_\n]+?)_(?!\w)/g, '$1$2');
}

function sentences(words: string): string[] {
  const parts = words
    .split(/\n+|(?<=[.!?…])\s+/)
    .map((part) => part.replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, ''))
    .filter((part) => /[\p{L}\p{N}]/u.test(part));
  const cut: string[] = [];
  for (let part of parts) {
    while (part.length > LONGEST) {
      const comma = part.lastIndexOf(', ', LONGEST);
      const space = part.lastIndexOf(' ', LONGEST);
      const at = comma > LONGEST / 2 ? comma + 1 : space > 0 ? space : LONGEST;
      cut.push(part.slice(0, at).trim());
      part = part.slice(at).trim();
    }
    if (part) cut.push(part);
  }
  return cut;
}

const quality = (named: SpeechSynthesisVoice): 0 | 1 | 2 =>
  /\(premium\)/i.test(named.name) ? 2 : /\(enhanced\)/i.test(named.name) ? 1 : 0;

const tongue = (tag: string): string => tag.split(/[-_]/)[0]?.toLowerCase() ?? '';

export interface Voice {
  id: string;
  name: string;
  language: string;
  quality: 0 | 1 | 2;
}

const NOVELTY = new Set([
  'Albert',
  'Bad News',
  'Bahh',
  'Bells',
  'Boing',
  'Bubbles',
  'Cellos',
  'Good News',
  'Jester',
  'Organ',
  'Superstar',
  'Trinoids',
  'Whisper',
  'Wobble',
  'Zarvox',
]);

function listed(synth: SpeechSynthesis): Voice[] {
  const mine = tongue(navigator.language || 'en');
  const near = (voice: Voice) => (tongue(voice.language) === mine ? 0 : 1);
  const odd = (voice: Voice) => (NOVELTY.has(voice.name) ? 1 : 0);
  return synth
    .getVoices()
    .map((each) => ({
      id: each.voiceURI,
      name: each.name,
      language: each.lang.replace('_', '-'),
      quality: quality(each),
    }))
    .sort(
      (a, b) =>
        near(a) - near(b) ||
        (near(a) ? a.language.localeCompare(b.language) : 0) ||
        b.quality - a.quality ||
        odd(a) - odd(b) ||
        a.name.localeCompare(b.name),
    );
}

const voices = createStore<Voice[]>([]);
const synthNow = voice();
if (synthNow) {
  const refresh = () => voices.set(listed(synthNow));
  refresh();
  synthNow.addEventListener?.('voiceschanged', refresh);
}
export const useVoices = (): Voice[] => useStore(voices, (now) => now);

const KEY = 'murmello.voice.1';

function kept(): string | null {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

export const chosenVoice = createStore<string | null>(kept());

export function chooseVoice(id: string | null): void {
  chosenVoice.set(id);
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {}
}

export function bestVoice(among: Voice[]): Voice | null {
  const mine = tongue(navigator.language || 'en');
  const here = (each: Voice) => (each.language === navigator.language ? 1 : 0);
  const natural = among.filter((each) => tongue(each.language) === mine && each.quality > 0);
  return natural.sort((a, b) => b.quality - a.quality || here(b) - here(a))[0] ?? null;
}

function reader(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const among = listed(synth);
  const id = among.find((each) => each.id === chosenVoice.get())?.id ?? bestVoice(among)?.id;
  return (id && synth.getVoices().find((each) => each.voiceURI === id)) || null;
}

export const SAMPLE = 'This is how a reply sounds when it is read aloud.';

export function stopSpeaking(id?: string): void {
  if (id !== undefined && speaking.get() !== id) return;
  reading += 1;
  speaking.set(null);
  voice()?.cancel();
}

export function speak(id: string, markdown: string): void {
  const synth = voice();
  if (!synth || !canSpeak()) return;
  stopSpeaking();
  const parts = sentences(plainWords(markdown));
  if (!parts.length) return;
  const mine = reading;
  const done = () => {
    if (reading === mine) stopSpeaking();
  };
  speaking.set(id);
  const natural = reader(synth);
  parts.forEach((part, at) => {
    const utterance = new SpeechSynthesisUtterance(part);
    if (natural) {
      utterance.voice = natural;
      utterance.lang = natural.lang;
    }
    if (at === parts.length - 1) utterance.onend = done;
    utterance.onerror = done;
    synth.speak(utterance);
  });
}
