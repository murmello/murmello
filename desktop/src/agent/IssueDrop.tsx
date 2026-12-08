import { useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { draggedIssue, giveIssueSaying, type HandedIssue, ISSUE_DRAG } from '../model/given-issue.ts';
import { actionBrief, actionName, type IssueAction, issueActions } from '../model/issue-actions.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { useSource } from '../world.tsx';

/** The least width a zone is given: fewer stand side by side in a conversation narrower than that for each. */
const ZONE = 150;

/** How many zones stand side by side: a row of up to three, two rows from four on (four are quadrants). */
const across = (count: number) => (count <= 3 ? count : Math.ceil(count / 2));

/** The actions in rows of at most `wide`. */
function rowsOf(actions: IssueAction[], wide: number): IssueAction[][] {
  const rows: IssueAction[][] = [];
  for (let at = 0; at < actions.length; at += wide) rows.push(actions.slice(at, at + wide));
  return rows;
}

function Zones({ agent, handed }: { agent: Agent; handed: HandedIssue }) {
  const source = useSource();
  const actions = useStore(issueActions, (state) => state);
  const [over, setOver] = useState<string | null>(null);
  const node = useRef<HTMLDivElement>(null);
  // As many side by side as the conversation has room for, measured once: its width holds while a drag lasts.
  const [fits, setFits] = useState(3);
  useLayoutEffect(() => {
    if (node.current) setFits(Math.max(1, Math.floor(node.current.clientWidth / ZONE)));
  }, []);
  const rows = rowsOf(actions, Math.min(across(actions.length), fits));
  const { issue } = handed;

  // The zones go with the drop, so what happens next is said: at once where the description is still to be read,
  // then how it went.
  const drop = (action: IssueAction) => {
    const slow = window.setTimeout(() => toast(`Reading ${issue.key} to give it to ${agent.name}…`, 20_000), 300);
    void giveIssueSaying((text) => source.send(agent.id, text), agent.name, handed, action).then((said) => {
      window.clearTimeout(slow);
      toast(said, 4000);
    });
  };

  return (
    <div className="issue-drop" ref={node} role="group" aria-label={`Give ${issue.key} to ${agent.name}`}>
      <p className="issue-drop-what">
        <span>
          Give <b>{issue.key}</b> to {agent.name}
        </span>
        <span className="clip">{issue.title}</span>
      </p>
      <div className="issue-zones">
        {rows.map((row) => (
          <div className="issue-zones-row" key={row.map((each) => each.id).join(' ')}>
            {row.map((action) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: a place to drop on, there only while an issue is dragged; Give to in the Issues tab does the same from the keyboard
              <div
                key={action.id}
                className={cx('issue-zone', over === action.id && 'over')}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(ISSUE_DRAG)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                  setOver(action.id);
                }}
                onDragLeave={() => setOver((now) => (now === action.id ? null : now))}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(action);
                }}
              >
                <Icon name={action.icon} size="lg" />
                <b>{actionName(action)}</b>
                <small>{actionBrief(action)}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Where an issue dragged from the Issues tab is dropped: while one is dragged, the conversation is covered by a zone
 * for each action (Work on it, Plan, Review… as Settings has them), four of them as quadrants. Dropped on one, the
 * issue goes to this agent with that action's instructions. Let go of anywhere else, nothing is sent.
 */
export function IssueDrop({ agent }: { agent: Agent }) {
  const handed = useStore(draggedIssue, (state) => state);
  return handed ? <Zones agent={agent} handed={handed} /> : null;
}
