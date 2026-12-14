import { type ReactNode, useLayoutEffect, useRef } from 'react';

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
