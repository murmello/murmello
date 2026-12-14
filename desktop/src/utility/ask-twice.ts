import { useEffect, useState } from 'react';

const ASKING = 4000;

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
