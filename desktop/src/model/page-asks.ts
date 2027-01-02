import type { PageAsk, PageWant } from '../../shell/bridge.ts';
import { isLoopback } from '../../shell/web-address.ts';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { createStore } from './store.ts';

export const pageAsks = createStore<Record<number, PageAsk[]>>({});

shell()?.web.onAsks(({ page, asks }) => {
  if (asks.length && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  pageAsks.set((all) => {
    const { [page]: _before, ...rest } = all;
    return asks.length ? { ...rest, [page]: asks } : rest;
  });
});

const wantWords: Record<PageWant, string> = {
  camera: 'use your camera',
  microphone: 'use your microphone',
  location: 'know where you are',
  notifications: 'send you notifications',
  clipboard: 'read what you copied',
};

function placeWords(origin: string, machine: string): string {
  const { host, hostname, port } = new URL(origin);
  return isLoopback(hostname) ? `localhost${port ? `:${port}` : ''} on ${machine}` : host;
}

export function askWords(ask: PageAsk, machine: string): string {
  const wants = ask.wants.length === 2 ? 'use your camera and microphone' : ask.wants.map((want) => wantWords[want])[0];
  const within = ask.within ? `, inside ${placeWords(ask.within, machine)},` : '';
  return `${placeWords(ask.origin, machine)}${within} wants to ${wants}.`;
}

export function answerAsk(ask: PageAsk, allow: boolean): void {
  void shell()
    ?.web.answerAsk(ask.id, allow)
    .then((given) => {
      if (!given)
        toast(
          'macOS keeps that from Murmello. Allow it in System Settings, under Privacy & Security, then ask for it again.',
        );
    });
}
