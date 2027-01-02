import type { CSSProperties } from 'react';
import { cx } from '../kit.tsx';
import { SideResizer, useSideColumn } from '../lib/side-column.tsx';
import { useStore } from '../model/store.ts';
import { setUtilityWidth, startMenu, UTILITY, ui } from '../model/ui.ts';
import { Launcher } from '../utility/UtilityIsland.tsx';
import { PanelPin, PanelRoom } from '../window/PanelButton.tsx';
import { AgentStarter } from './AgentStarter.tsx';
import { Starter } from './Starter.tsx';

export function Home() {
  const menu = useStore(startMenu, (state) => state);
  const utility = useStore(ui, (state) => state.utility);
  const width = useStore(ui, (state) => state.utilityWidth);
  const column = useSideColumn(width, UTILITY, setUtilityWidth);
  return (
    <div
      className={cx('isles', !utility && 'util-closed')}
      ref={column.stage}
      style={{ '--util-w': `${width}px` } as CSSProperties}
    >
      <section className="isle grow talk home" aria-label="Start a new agent">
        <header className="ih under-corner">
          <h2>New agent</h2>
          <PanelRoom />
        </header>
        <div className="home-start">
          <div className="menu starter-card">
            {menu ? <AgentStarter id="start-home" /> : <Starter id="start-home" />}
          </div>
        </div>
      </section>
      <div className="col aux ucol" inert={!utility}>
        <SideResizer
          label="Width of the utility island"
          width={width}
          limits={UTILITY}
          column={column}
          save={setUtilityWidth}
        />
        <Launcher agent={null} />
      </div>
      <PanelPin />
    </div>
  );
}
