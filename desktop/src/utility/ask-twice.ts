import { useEffect, useState } from 'react';

/** How long a press that asks once more goes on asking before it is the plain action again (ms). */
const ASKING = 4000;

/**
 * A press that asks once more, in place, before what can't be got back from inside the app: work thrown away, a merge,
 * every Web tab signed out. The first `press` asks, and a second while it still asks does `act`. `sure` is true while
 * it asks, for the control to say its question. `live` is whether the control is there to be pressed: one that goes (a
 * menu closed) stops asking.
 */
export function useAskTwice(act: () => void, live = true): { sure: boolean; press: () => void } {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    if (!live) {
      setSure(false);
      return;
    }
    const timer = window.setTimeout(() => setSure(false), ASKING);
    return () => window.clearTimeout(timer);
  }, [sure, live]);
  return {
    sure: sure && live,
    press: () => {
      if (!sure) {
        setSure(true);
        return;
      }
      setSure(false);
      act();
    },
  };
}
