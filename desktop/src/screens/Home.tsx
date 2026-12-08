import type { CSSProperties } from 'react';
import { cx } from '../kit.tsx';
import { SideResizer, useSideColumn } from '../lib/side-column.tsx';
import { useStore } from '../model/store.ts';
import { setUtilityWidth, UTILITY, ui } from '../model/ui.ts';
import { Launcher } from '../utility/UtilityIsland.tsx';
import { PanelPin } from '../window/PanelButton.tsx';
import { NewAgent } from './NewAgent.tsx';

/** The page when nothing is picked: an agent's page with no agent yet. Where its conversation would be, one that
 *  starts with the first message typed in it (`NewAgent`); beside it, the tools it will have. */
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
        <NewAgent />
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
