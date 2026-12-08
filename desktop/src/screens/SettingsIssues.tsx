import { useEffect, useState } from 'react';
import { Button, IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import {
  ACTION_ICONS,
  actionName,
  addAction,
  areBuiltIn,
  changeAction,
  type IssueAction,
  issueActions,
  MOST,
  moveAction,
  removeAction,
  restoreActions,
} from '../model/issue-actions.ts';
import { useStore } from '../model/store.ts';

/** How long Restore waits for its second press before it is the first again. */
const SURE = 4000;

function Action({ action, at, count, fresh }: { action: IssueAction; at: number; count: number; fresh: boolean }) {
  const named = actionName(action);
  return (
    <li className="ia">
      <div className="ia-head">
        <Picker
          label={`Glyph of ${named}`}
          look="icon"
          icon={action.icon}
          value={action.icon}
          options={ACTION_ICONS.map((each) => ({ id: each.id, name: each.name, icon: each.id }))}
          onPick={(icon) => changeAction(action.id, { icon })}
        />
        <div className="field">
          <input
            type="text"
            spellCheck={false}
            maxLength={40}
            placeholder="Name"
            aria-label="Name"
            // biome-ignore lint/a11y/noAutofocus: the action just added is the one being named
            autoFocus={fresh}
            value={action.name}
            onChange={(event) => changeAction(action.id, { name: event.target.value })}
          />
        </div>
        <span className="grow" />
        <IconButton
          icon="up"
          small
          label="Move earlier"
          disabled={at === 0}
          onClick={() => moveAction(action.id, -1)}
        />
        <IconButton
          icon="down"
          small
          label="Move later"
          disabled={at === count - 1}
          onClick={() => moveAction(action.id, 1)}
        />
        <IconButton
          icon="x"
          small
          label={`Remove ${named}`}
          disabled={count === 1}
          onClick={() => removeAction(action.id)}
        />
      </div>
      <textarea
        className="ia-prompt"
        rows={3}
        maxLength={4000}
        placeholder="What the agent is told to do with the issue"
        aria-label={`Instructions of ${named}`}
        value={action.prompt}
        onChange={(event) => changeAction(action.id, { prompt: event.target.value })}
      />
    </li>
  );
}

/** Settings → Issues: what an issue can be given to an agent for. Each action is a zone an issue dragged over a
 *  conversation can be dropped on and a choice under the Issues tab's Give to, in the order they are in here. A change
 *  takes hold as it is made. */
export function IssueActions() {
  const actions = useStore(issueActions, (state) => state);
  const [fresh, setFresh] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const back = window.setTimeout(() => setSure(false), SURE);
    return () => window.clearTimeout(back);
  }, [sure]);
  const restore = () => {
    if (!sure) return setSure(true);
    restoreActions();
    setSure(false);
  };
  return (
    <>
      <h6>Giving an issue to an agent</h6>
      <p className="ia-about">
        Drag an issue from the Issues tab onto a conversation and drop it on one of these, or pick one under Give to.
        The agent gets the issue, then the instructions written here.
      </p>
      <ul className="list rows ia-list">
        {actions.map((action, at) => (
          <Action key={action.id} action={action} at={at} count={actions.length} fresh={fresh === action.id} />
        ))}
      </ul>
      <div className="ia-foot">
        <Button kind="sec" small icon="plus" disabled={actions.length >= MOST} onClick={() => setFresh(addAction())}>
          Add an action
        </Button>
        {areBuiltIn(actions) ? null : (
          <Button kind="quiet" small className={sure ? 'danger' : undefined} onClick={restore}>
            {sure ? 'Restore, and lose these?' : 'Restore the built-in ones'}
          </Button>
        )}
        {actions.length >= MOST ? <small>{MOST} is the most a conversation has room for.</small> : null}
      </div>
    </>
  );
}
