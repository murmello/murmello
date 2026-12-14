import { createContext, useContext } from 'react';
import { IconButton } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { useStore } from '../model/store.ts';
import { panelShown, toggleUtility, ui } from '../model/ui.ts';

export const PaneAgent = createContext<string | null>(null);

function PanelButton() {
  const agent = useContext(PaneAgent);
  const shown = useStore(ui, (state) => (agent ? panelShown(state, agent) : state.utility));
  return (
    <IconButton
      icon="panel"
      label={shown ? 'Hide the utility panel' : 'Show the utility panel'}
      keys={shortcut('J')}
      aria-pressed={shown}
      onClick={() => toggleUtility(agent ?? undefined)}
    />
  );
}

export function PanelPin() {
  return (
    <div className="panel-pin">
      <PanelButton />
    </div>
  );
}

export function PanelRoom() {
  return <span className="panel-room" aria-hidden="true" />;
}
