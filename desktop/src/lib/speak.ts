import { createStore, useStore } from '../model/store.ts';

/**
 * Reading a reply aloud with the system's voice (the browser's `speechSynthesis`): one thing at a time across the app,
 * a new one stopping the one before. What is read is the reply's plain words: its Markdown marks off, a fenced block of
 * code said only as "code block", a link said by its words and not its address. The words go as sentence-sized
 * utterances queued in order, since the browser cuts a long single one off.
 */

/** The longest utterance, in characters: a longer sentence is cut at a comma or a space. */
const LONGEST = 220;

/** The entry being read aloud, by its id; null when nothing is. */
const speaking = createStore<string | null>(null);
/** Counts each reading, so an utterance of one that was stopped doesn't end the one after it. */
let reading = 0;

const voice = (): SpeechSynthesis | null => (typeof window !== 'undefined' && window.speechSynthesis) || null;

/** Whether this page can read aloud at all. */
export const canSpeak = (): boolean => voice() !== null && typeof SpeechSynthesisUtterance === 'function';

/** Whether an entry is being read aloud now. */
export const useSpeaking = (id: string): boolean => useStore(speaking, (now) => now === id);

/** Markdown as the words a voice says. */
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

/** Plain words as utterances: a sentence each, a long one cut at a comma or a space. */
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

/** How natural a system voice is, by how the system names it: its premium voices (2), then its enhanced ones (1). */
const quality = (named: SpeechSynthesisVoice): 0 | 1 | 2 =>
  /\(premium\)/i.test(named.name) ? 2 : /\(enhanced\)/i.test(named.name) ? 1 : 0;

/** The language part of a tag: `en` of `en-US` or `en_US`. */
const tongue = (tag: string): string => tag.split(/[-_]/)[0]?.toLowerCase() ?? '';

/** A voice the system has, as Settings lists it: `id` is the system's own address for it. */
export interface Voice {
  id: string;
  name: string;
  /** Its language as a tag: `en-US`. */
  language: string;
  quality: 0 | 1 | 2;
}

/** The Mac's voices made for effect, not for reading (a voice of bells, a whisper): listed after the others. */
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

/** The system's voices: those of the page's language first, the most natural first among them, then by name, the
 *  ones made for effect last. */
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

/** The voices installed now. The system lists them a moment after the page loads and says when they change. */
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

/** The voice chosen in Settings, by its id; null leaves the choice to the app, which takes the most natural one. */
export const chosenVoice = createStore<string | null>(kept());

/** Chooses the voice replies are read in, kept on this machine; null for the app's own choice. */
export function chooseVoice(id: string | null): void {
  chosenVoice.set(id);
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // Kept for this window only.
  }
}

/** The voice the app takes when none is chosen: the most natural one in the page's language, when the system has any
 *  beyond its plain ones. With none, the system's own default reads. */
export function bestVoice(among: Voice[]): Voice | null {
  const mine = tongue(navigator.language || 'en');
  const here = (each: Voice) => (each.language === navigator.language ? 1 : 0);
  const natural = among.filter((each) => tongue(each.language) === mine && each.quality > 0);
  return natural.sort((a, b) => b.quality - a.quality || here(b) - here(a))[0] ?? null;
}

/** The system's voice to read in: the one chosen while it is still installed, else the app's own choice. */
function reader(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const among = listed(synth);
  const id = among.find((each) => each.id === chosenVoice.get())?.id ?? bestVoice(among)?.id;
  return (id && synth.getVoices().find((each) => each.voiceURI === id)) || null;
}

/** What Listen says in Settings, so a voice can be heard before it is chosen. */
export const SAMPLE = 'This is how a reply sounds when it is read aloud.';

/** Stops reading aloud: anything, or only the entry `id` when it is the one being read. */
export function stopSpeaking(id?: string): void {
  if (id !== undefined && speaking.get() !== id) return;
  reading += 1;
  speaking.set(null);
  voice()?.cancel();
}

/** Reads an entry's Markdown aloud, stopping whatever was being read. */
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
