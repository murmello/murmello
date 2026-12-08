import { createStore, useStore } from '../model/store.ts';

/** A line that appears at the bottom of the window for a moment to say something happened. One at a time: a new one
 *  takes the place of the one showing. */

interface Toast {
  id: number;
  text: string;
}

const showing = createStore<Toast | null>(null);
let serial = 0;
let leaving = 0;

export function toast(text: string, stay = 2600): void {
  window.clearTimeout(leaving);
  showing.set({ id: ++serial, text });
  leaving = window.setTimeout(() => showing.set(null), stay);
}

export function Toasts() {
  const now = useStore(showing, (toast) => toast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {now ? (
        <div className="toast" key={now.id}>
          {now.text}
        </div>
      ) : null}
    </div>
  );
}
