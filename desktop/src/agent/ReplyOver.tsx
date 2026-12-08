import { type ReactNode, useLayoutEffect, useRef } from 'react';

/** A conversation with its reply box over the foot of it: what was said runs on under the box, seen round it and gone
 *  behind it, and the conversation has room at its end as tall as the box, so its last words can still be scrolled
 *  above it. The box's height is measured as it grows and shrinks. The conversation is never scrolled from here:
 *  whether it stays at its end as that room changes is the conversation's own to say, which knows whether the person
 *  is following it or has scrolled away (`lib/follow.ts`). */
export function ReplyOver({ children }: { children: ReactNode }) {
  const node = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stack = node.current;
    const reply = stack?.querySelector<HTMLElement>(':scope > .composer');
    if (!stack || !reply) return;
    const measure = () => stack.style.setProperty('--reply', `${reply.offsetHeight}px`);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(reply);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="replyover" ref={node}>
      {children}
    </div>
  );
}
