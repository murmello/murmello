import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { capture } from './pointer.ts';

export interface SideLimits {
  min: number;
  initial: number;
  max: number;
}

const MAIN_MIN = 400;

export function widestSide(stage: number, gap: number, limits: SideLimits): number {
  return Math.max(limits.min, Math.min(limits.max, stage - MAIN_MIN - gap));
}

export function useSideColumn(width: number, limits: SideLimits, save: (width: number) => void) {
  const stage = useRef<HTMLDivElement>(null);
  const kept = useRef(width);
  kept.current = width;

  const fit = (wanted: number) => {
    const node = stage.current;
    if (!node) return wanted;
    const fitted = Math.min(
      wanted,
      widestSide(node.clientWidth, parseFloat(getComputedStyle(node).columnGap) || 8, limits),
    );
    node.style.setProperty('--util-w', `${fitted}px`);
    return fitted;
  };
  useLayoutEffect(() => {
    fit(width);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: made once; fit reads the latest width through a ref
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const resized = new ResizeObserver(() => fit(kept.current));
    resized.observe(node);
    return () => resized.disconnect();
  }, []);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const node = stage.current;
    if (!node || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const from = event.clientX;
    const began = parseFloat(node.style.getPropertyValue('--util-w')) || width;
    let now = began;
    let frame = 0;
    capture(handle, event.pointerId);
    node.classList.add('resizing');
    const moved = (move: globalThis.PointerEvent) => {
      const wanted = Math.max(limits.min, began + from - move.clientX);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        now = fit(wanted);
      });
    };
    const done = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', moved);
      node.classList.remove('resizing');
      save(now);
    };
    handle.addEventListener('pointermove', moved);
    handle.addEventListener('pointerup', done, { once: true });
    handle.addEventListener('pointercancel', done, { once: true });
  };

  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0;
    if (!step) return;
    event.preventDefault();
    save(fit(width + step));
  };

  return { stage, drag, nudge };
}

export function SideResizer({
  label,
  width,
  limits,
  column,
  save,
}: {
  label: string;
  width: number;
  limits: SideLimits;
  column: ReturnType<typeof useSideColumn>;
  save: (width: number) => void;
}) {
  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={column.drag}
      onDoubleClick={() => save(limits.initial)}
      onKeyDown={column.nudge}
    />
  );
}
