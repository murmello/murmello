import { useEffect, useRef } from 'react';
import type { Editor } from '../../shell/bridge.ts';
import { IconButton, Tool } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import type { Agent } from '../model/types.ts';
import { useSource } from '../world.tsx';

export const editorWords = {
  menu: 'Open in editor',
  open: (editor: Editor) => `Open in ${editor.name}`,
  none: 'No editor found. Install VS Code, Cursor, Zed or Windsurf.',
};

/** Open in editor, as the Swift app offers it (`EditorOpenMenu`): the editors installed here, each opening the agent's
 *  folder (or `file`) where its work is on this machine, or its branch checked out here where it is on GitHub, which
 *  each option says first. Where it is neither, or a source has no editors to offer, there is nothing to press.
 *  `glyph` draws it as a small glyph alone, for a row of them beside what they act on. */
export function EditorMenu({
  agent,
  file,
  label,
  watch,
  glyph,
}: {
  agent: Agent;
  file?: { path: string };
  label: string;
  watch?: unknown;
  glyph?: boolean;
}) {
  const source = useSource();
  const { editorsFor } = source;
  // The editors as last found at once, and looked for again behind them: as it opens, and whenever what it watches
  // changes.
  const { value: editors, again } = useKept<Editor[] | null>(editorsFor ? `editors\n${agent.id}` : null, () =>
    editorsFor ? editorsFor(agent.id) : Promise.reject(new Error('Editors aren’t looked for here.')),
  );
  const watched = useRef(watch);
  useEffect(() => {
    if (Object.is(watched.current, watch)) return;
    watched.current = watch;
    void again();
  }, [watch, again]);
  if (!editors || !source.openInEditor) return null;
  if (!editors.length) {
    const none = () => toast(editorWords.none, 6000);
    return glyph ? (
      <IconButton small icon="code" label={label} onClick={none} />
    ) : (
      <Tool icon="code" label={label} onClick={none}>
        {editorWords.menu}
      </Tool>
    );
  }
  const open = source.openInEditor;
  return (
    <Picker
      label={label}
      look={glyph ? 'icon' : 'tool'}
      small={glyph === true}
      icon="code"
      says={editorWords.menu}
      value={null}
      options={editors.map((editor) => ({ id: editor.id, name: editorWords.open(editor) }))}
      onPick={(editor) =>
        void open(agent.id, editor, file).then(
          (said) => toast(said),
          (problem) => toast(problem instanceof Error ? problem.message : 'It didn’t open.', 6000),
        )
      }
    />
  );
}
