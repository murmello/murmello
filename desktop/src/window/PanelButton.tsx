import { createContext, useContext } from 'react';
import { IconButton } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { useStore } from '../model/store.ts';
import { panelShown, toggleUtility, ui } from '../model/ui.ts';

/** The agent whose pane this is, when it is one: its own utility panel is the one the button opens. */
export const PaneAgent = createContext<string | null>(null);

/** The utility panel's button. */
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

/** The utility panel's button, drawn once at its pane's top right corner, over the islands: at the right end of the
 *  conversation's head while the panel is hidden, and of the panel's own head while it is shown. It is the same
 *  button in the same place either way, so it stands still while the panel opens and closes beside it. Written after
 *  the islands, so a press on it is its own and not the window's handle under it (`design/app.css`). */
export function PanelPin() {
  return (
    <div className="panel-pin">
      <PanelButton />
    </div>
  );
}

/** The room an island's head keeps at its right end for the panel's button (`PanelPin`). The conversation's head
 *  always has one, which closes as the panel opens (`design/app-level.css`), so what stands before it never passes
 *  under the button. */
export function PanelRoom() {
  return <span className="panel-room" aria-hidden="true" />;
}
