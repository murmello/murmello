import { useEffect, useState } from 'react';
import { Light } from '../kit.tsx';
import { every, opening, shown, words, worth } from '../model/dev-servers.ts';
import type { Agent } from '../model/types.ts';
import { showTab } from '../model/ui.ts';
import type { Port } from '../model/web.ts';
import { useSource } from '../world.tsx';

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
        () => {},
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
        if (source.browser) opening.ask(agent.id, port.port);
        showTab(agent.id, 'web');
      }}
    >
      <Light tone="idle" />
      <span className="mono">{words.chip(port)}</span>
    </button>
  ));
}
