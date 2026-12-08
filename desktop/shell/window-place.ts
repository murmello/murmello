/**
 * The window's size and place, kept between runs as the Swift app keeps its window's frame (`setFrameAutosaveName`):
 * where the person left it, and zoomed if it was. Full screen is not kept, as macOS keeps it for no app's window. A
 * place no screen shows any more (a screen unplugged) is not taken: the window opens where a new one would.
 *
 * Nothing here needs Electron.
 */

import { readFileSync, writeFileSync } from 'node:fs';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Place extends Rect {
  /** Zoomed to fill its screen. `x`… are its size and place unzoomed, for when it is put back. */
  zoomed: boolean;
}

/** How much of the window's top a screen must show for its place to be taken: enough to grab it by. */
const GRAB = { width: 120, height: 44 };

const isRect = (value: unknown): value is Rect => {
  const { x, y, width, height } = (value ?? {}) as Record<string, unknown>;
  return (
    [x, y, width, height].every((each) => typeof each === 'number' && Number.isFinite(each)) &&
    (width as number) > 0 &&
    (height as number) > 0
  );
};

/** The place as kept, read leniently: anything that isn't one is none. */
export function placeFrom(value: unknown): Place | null {
  if (!isRect(value)) return null;
  const { x, y, width, height } = value;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    zoomed: (value as { zoomed?: unknown }).zoomed === true,
  };
}

/** The kept place where a screen still shows the window's top, no smaller than the window may be; else null. */
export function placeOn(place: Place | null, screens: Rect[], least: { width: number; height: number }): Place | null {
  if (!place) return null;
  const width = Math.max(place.width, least.width);
  const height = Math.max(place.height, least.height);
  const top = { x: place.x, y: place.y, width, height: GRAB.height };
  const shown = screens.some((screen) => {
    const across = Math.min(top.x + top.width, screen.x + screen.width) - Math.max(top.x, screen.x);
    const down = Math.min(top.y + top.height, screen.y + screen.height) - Math.max(top.y, screen.y);
    return across >= Math.min(GRAB.width, width) && down >= GRAB.height;
  });
  return shown ? { ...place, width, height } : null;
}

/** Where the place is kept: a small file in the app's data. */
export function placeFile(file: string): { read(): Place | null; write(place: Place): void } {
  return {
    read: () => {
      try {
        return placeFrom(JSON.parse(readFileSync(file, 'utf8')));
      } catch {
        return null;
      }
    },
    write: (place) => {
      try {
        writeFileSync(file, JSON.stringify(place));
      } catch {
        // Not kept: the next window opens where a new one would.
      }
    },
  };
}
