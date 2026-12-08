import { useState } from 'react';
import { Icon } from '../kit.tsx';
import type { SentSetUp } from '../model/profile-setup.ts';

/**
 * A profile given to the agent to set up, as the message that asked shows: the profile's name, what it held then and
 * its folder. What the agent was asked after it is folded under Show what was sent, so the card stays small in the
 * conversation. It is drawn as an issue given to the agent is (`IssueCard.tsx`).
 */
export function ProfileSetUpCard({ setUp, told }: { setUp: SentSetUp; told: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="issue-card setup-card">
      <header>
        <Icon name="profiles" size="sm" />
        <b className="clip">Set up profile</b>
      </header>
      <p className="issue-card-title">{setUp.name}</p>
      <small>{setUp.holds ? `Holds ${setUp.holds}` : 'Nothing set up yet'}</small>
      <small className="setup-card-folder" data-tip={setUp.folder}>
        {setUp.folder}
      </small>
      {told ? (
        <>
          <button type="button" className="issue-card-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? 'down' : 'right'} size="sm" />
            {open ? 'Hide what was sent' : 'Show what was sent'}
          </button>
          {open ? (
            <dl>
              <div>
                <dt>Instructions</dt>
                <dd>{told}</dd>
              </div>
            </dl>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
