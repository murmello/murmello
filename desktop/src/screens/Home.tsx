import type { CSSProperties } from 'react';
import { cx, Empty } from '../kit.tsx';
import { SideResizer, useSideColumn } from '../lib/side-column.tsx';
import { useStore } from '../model/store.ts';
import { setUtilityWidth, UTILITY, ui } from '../model/ui.ts';
import { Launcher } from '../utility/UtilityIsland.tsx';
import { PanelPin, PanelRoom } from '../window/PanelButton.tsx';
import { AgentStarter } from './AgentStarter.tsx';

export function Home() {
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
          <Empty icon="new" title="Start a new agent">
            Pick what it runs. It opens in its own terminal, in the folder set here, with its changes, shells and files
            beside it.
          </Empty>
          <div className="menu starter-card">
            <AgentStarter id="start-home" />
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
