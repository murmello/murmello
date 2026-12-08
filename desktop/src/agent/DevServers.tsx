import { useEffect, useState } from 'react';
import { Light } from '../kit.tsx';
import { every, opening, shown, words, worth } from '../model/dev-servers.ts';
import type { Agent } from '../model/types.ts';
import { showTab } from '../model/ui.ts';
import type { Port } from '../model/web.ts';
import { useSource } from '../world.tsx';

/** The dev servers it runs, in the reply box's line, as the Swift app's (`DevServerChips`): up to two of the ports its
 *  machine listens on, leaving out what a person never opens (databases, debuggers), read every 15 seconds: none while
 *  its machine sleeps, which listing them never wakes. Pressed, a chip opens its port in the Web tab. */
export function DevServers({ agent }: { agent: Agent }) {
  const source = useSource();
  const [ports, setPorts] = useState<Port[]>([]);
  useEffect(() => {
    const list = source.ports;
    if (!list) {
      setPorts([]);
      return;
    }
    let gone = false;
    const read = () =>
      void list(agent.id).then(
        (found) => {
          if (!gone) setPorts(found.asleep ? [] : worth(found.ports).slice(0, shown));
        },
        () => {
          // The next read.
        },
      );
    read();
    const timer = setInterval(read, every);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [agent.id, source]);

  return ports.map((port) => (
    <button
      type="button"
      className="chip devport"
      key={port.port}
      aria-label={words.help(port)}
      data-tip={words.help(port)}
      onClick={() => {
        // Where the Web tab is a browser, it opens the port; the demo's shows its own page.
        if (source.browser) opening.ask(agent.id, port.port);
        showTab(agent.id, 'web');
      }}
    >
      <Light tone="idle" />
      <span className="mono">{words.chip(port)}</span>
    </button>
  ));
}
