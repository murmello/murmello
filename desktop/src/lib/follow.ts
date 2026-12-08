/**
 * Keeps a scrolling view at the end of what it shows while that grows, as a reply being written is read: the view
 * glides after the end rather than jumping to it. Where nothing is being written (`glides` says so) the view is put
 * at the end at once, so a conversation just opened is never seen scrolling to its end.
 *
 * Any move up by the person turns that off: the wheel, a key, a drag of the bar or of the page, however small. From
 * then on nothing here moves the view, whatever arrives, so there is never a tug of war with a slow scroll. It is
 * turned on again only by the person: by bringing the view all the way back to the end, or by `toEnd`. Coming near
 * the end is not enough, since the small moves down within a slow scroll up come near it too.
 */
export interface Following {
  /** Whether the view follows its end now. */
  readonly following: boolean;
  /** What the view shows was drawn again: its end is gone after, when it is followed. */
  grown(): void;
  /** Back to the end at once, and following it again. */
  toEnd(): void;
  stop(): void;
}

/** How long after a move up nothing turns following on again, in milliseconds. */
const QUIET = 300;
/** How far from the end the person is before a way back is offered, in pixels. */
const AWAY = 80;
/** How quickly the view closes on the end: the time, in milliseconds, in which it covers about two thirds of the way. */
const PACE = 60;
/** The keys that scroll a view up. */
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export function follow(
  view: HTMLElement,
  options: {
    /** What the view scrolls: followed as it changes size by itself (a picture loading, a block opening). */
    content?: HTMLElement | null;
    /** What else moves the end as it changes size: something beside the view that the view keeps room for. */
    sized?: (Element | null | undefined)[];
    /** Told as the person gets far from the end, or back to it: whether to offer a way back. */
    onAway?: (away: boolean) => void;
    /** Whether the end is glided after as it moves: while something is being written. Otherwise, and when this is
     *  absent never, the view is put at the end at once: what grows as it is first drawn, a picture arriving. */
    glides?: () => boolean;
  } = {},
): Following {
  let following = true;
  let away = false;
  /** Where this last put the view: a scroll that lands above it was the person's. */
  let ours = view.scrollTop;
  /** Where the view was at the last scroll, to tell a scroll down from one up. */
  let last = view.scrollTop;
  /** When the person last moved up, by the page's clock. */
  let upAt = Number.NEGATIVE_INFINITY;
  /** The end as it is, and as it was before it last moved: a scroll that reached the end is heard after the end has
   *  moved on, and is known by having reached where the end was. */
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
  // Put at whole pixels, which the screen keeps as they are: a place between two would be moved to the nearest by
  // the screen itself, and that move would read as the person's.
  const put = (top: number) => {
    view.scrollTop = Math.round(top);
    ours = view.scrollTop;
    last = ours;
  };
  const halt = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  /** Whether the view is above where this put it and not at the end: the person moved it up. (What it shows getting
   *  shorter moves the view up too, but leaves it at the end.) */
  const movedUp = (top: number) => top < ours - 0.25 && end() - top > 2;
  const step = (now: number) => {
    frame = 0;
    if (!following) return;
    // Moved by the person since the last frame, before any scroll was heard: nothing is put over their move.
    if (movedUp(view.scrollTop)) {
      letGo();
      return;
    }
    const gap = end() - view.scrollTop;
    if (gap <= 0.5) return;
    // A whole screen or more behind (a conversation just read, a long block arriving at once) is not scrolled
    // through: the view is put at the end.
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
      // Moved by the person before any scroll was heard: nothing is put over their move.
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
    // With nothing above to scroll to, there is nothing to let go of.
    if (!following || end() <= 0) return;
    following = false;
    halt();
    say();
  };
  /** Turns following on again once the person has brought the view all the way back to the end: to the end as it
   *  is, or as it was a moment ago, since the end moves on while a reply is written and a scroll to it is heard a
   *  little late. Never in the moment after a move up. */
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
      // The wheel may be heard only after the view has moved, and the bar or a drag of the page says nothing else.
      if (movedUp(top)) letGo();
      else ours = top;
    } else if (top > last) reach();
    last = top;
    say();
  };
  // Heard on the way down to whatever is under the pointer, so nothing inside the view can keep it from this.
  view.addEventListener('wheel', wheeled, { passive: true, capture: true });
  view.addEventListener('keydown', keyed, { capture: true });
  view.addEventListener('scroll', scrolled, { passive: true });

  // The view or what it shows changing size by itself keeps the end in view too: the island being dragged wider, a
  // picture arriving.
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
      // At once, as a jump: no scrolling through everything in between.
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
