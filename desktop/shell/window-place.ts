import { readFileSync, writeFileSync } from 'node:fs';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Place extends Rect {
  zoomed: boolean;
}

const GRAB = { width: 120, height: 44 };

const isRect = (value: unknown): value is Rect => {
  const { x, y, width, height } = (value ?? {}) as Record<string, unknown>;
  return (
    [x, y, width, height].every((each) => typeof each === 'number' && Number.isFinite(each)) &&
    (width as number) > 0 &&
    (height as number) > 0
  );
};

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
      } catch {}
    },
  };
}
