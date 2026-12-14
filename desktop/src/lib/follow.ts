export interface Following {
  readonly following: boolean;
  grown(): void;
  toEnd(): void;
  stop(): void;
}

const QUIET = 300;
const AWAY = 80;
const PACE = 60;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export function follow(
  view: HTMLElement,
  options: {
    content?: HTMLElement | null;
    sized?: (Element | null | undefined)[];
    onAway?: (away: boolean) => void;
    glides?: () => boolean;
  } = {},
): Following {
  let following = true;
  let away = false;
  let ours = view.scrollTop;
  let last = view.scrollTop;
  let upAt = Number.NEGATIVE_INFINITY;
  let endNow = 0;
  let endWas = 0;
  let frame = 0;
  let then = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const end = () => Math.max(0, view.scrollHeight - view.clientHeight);

  const note = () => {
    const now = end();
    if (now === endNow) return;
    endWas = endNow;
    endNow = now;
  };
  note();
  endWas = endNow;
  const say = () => {
    const now = !following && end() - view.scrollTop > AWAY;
    if (now === away) return;
    away = now;
    options.onAway?.(now);
  };
  const put = (top: number) => {
    view.scrollTop = Math.round(top);
    ours = view.scrollTop;
    last = ours;
  };
  const halt = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const movedUp = (top: number) => top < ours - 0.25 && end() - top > 2;
  const step = (now: number) => {
    frame = 0;
    if (!following) return;
    if (movedUp(view.scrollTop)) {
      letGo();
      return;
    }
    const gap = end() - view.scrollTop;
    if (gap <= 0.5) return;
    if (still.matches || gap > view.clientHeight) {
      put(end());
      return;
    }
    const passed = Math.min(64, Math.max(1, now - then));
    then = now;
    put(Math.min(end(), view.scrollTop + Math.max(1, gap * (1 - Math.exp(-passed / PACE)))));
    frame = requestAnimationFrame(step);
  };
  const glide = () => {
    if (!following) return;
    if (options.glides && !options.glides()) {
      halt();
      if (movedUp(view.scrollTop)) letGo();
      else put(end());
      return;
    }
    if (frame) return;
    then = performance.now();
    frame = requestAnimationFrame(step);
  };
  const letGo = () => {
    upAt = performance.now();
    if (!following || end() <= 0) return;
    following = false;
    halt();
    say();
  };
  const reach = () => {
    if (following || performance.now() - upAt < QUIET) return;
    const top = view.scrollTop;
    if (end() - top > 2 && top < endWas - 1) return;
    following = true;
    glide();
    say();
  };

  const wheeled = (event: WheelEvent) => {
    if (event.deltaY < 0) letGo();
  };
  const keyed = (event: KeyboardEvent) => {
    if (UP_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey)) letGo();
  };
  const scrolled = () => {
    const top = view.scrollTop;
    if (following) {
      if (movedUp(top)) letGo();
      else ours = top;
    } else if (top > last) reach();
    last = top;
    say();
  };
  view.addEventListener('wheel', wheeled, { passive: true, capture: true });
  view.addEventListener('keydown', keyed, { capture: true });
  view.addEventListener('scroll', scrolled, { passive: true });

  const resized = new ResizeObserver(() => {
    note();
    if (following) glide();
    say();
  });
  resized.observe(view);
  for (const each of [options.content, ...(options.sized ?? [])]) if (each) resized.observe(each);

  return {
    get following() {
      return following;
    },
    grown() {
      note();
      if (following) glide();
      say();
    },
    toEnd() {
      following = true;
      upAt = Number.NEGATIVE_INFINITY;
      halt();
      put(end());
      say();
    },
    stop() {
      halt();
      resized.disconnect();
      view.removeEventListener('wheel', wheeled, { capture: true });
      view.removeEventListener('keydown', keyed, { capture: true });
      view.removeEventListener('scroll', scrolled);
    },
  };
}
