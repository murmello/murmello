import { useState } from 'react';
import { Icon, IconButton } from '../kit.tsx';
import { type SentIssue, TRACKER_NAMES } from '../model/given-issue.ts';
import { useSource } from '../world.tsx';

export function IssueCard({ issue, told }: { issue: SentIssue; told: string }) {
  const source = useSource();
  const [open, setOpen] = useState(false);
  const tracker = TRACKER_NAMES[issue.tracker];
  const about = [tracker, issue.state, issue.priority].filter(Boolean).join(' · ');
  const description = issue.description.trim();
  return (
    <div className="issue-card">
      <header>
        <Icon name="issues" size="sm" />
        <b className="clip">{issue.asked ?? 'Issue'}</b>
        <span className="grow" />
        <IconButton icon="open" small label={`Open in ${tracker}`} onClick={() => source.browser?.outside(issue.url)} />
      </header>
      <p className="issue-card-title">
        <span className="mono">{issue.key}</span>
        {issue.title}
      </p>
      <small>{about}</small>
      {description || told ? (
        <>
          <button type="button" className="issue-card-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? 'down' : 'right'} size="sm" />
            {open ? 'Hide what was sent' : 'Show what was sent'}
          </button>
          {open ? (
            <dl>
              {description ? (
                <div>
                  <dt>Description</dt>
                  <dd>{description}</dd>
                </div>
              ) : null}
              {told ? (
                <div>
                  <dt>Instructions</dt>
                  <dd>{told}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
