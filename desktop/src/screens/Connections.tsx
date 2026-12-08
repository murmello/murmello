import { useEffect, useId, useState } from 'react';
import type { GitHubState, Tracker } from '../../shell/bridge.ts';
import { Button, cx, Icon } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { issueConnectionChanged, issueConnections, readIssueConnections } from '../model/issue-connections.ts';
import { useKept } from '../model/kept.ts';
import { useStore } from '../model/store.ts';

/**
 * The services the app reaches for the person: GitHub (through this computer's GitHub CLI), Linear and Jira (with
 * their own keys, kept encrypted by this computer). Settings lists them all; the Issues tab offers Linear's and Jira's
 * forms when neither is connected. A connected tracker's own tools are given to the agents on this computer too
 * (`shell/issues.ts`).
 */

export type Service = 'github' | Tracker;
const names: Record<Service, string> = { github: 'GitHub', linear: 'Linear', jira: 'Jira' };

const said: Record<string, string> = {
  issues_unauthorized: 'That wasn’t accepted. Check it, then try again.',
  issues_unreachable: 'It couldn’t be reached. Check the connection, then try again.',
  issues_fields_missing: 'Fill in every field.',
  issues_unsealed: 'This computer can’t keep the keys safely, so they weren’t kept.',
  github_cli_missing: 'The GitHub CLI isn’t installed. Install it with brew install gh, then try again.',
  issues_failed: 'Something went wrong. Try again in a moment.',
};
export const connectionWords = (code: string) => said[code] ?? said.issues_failed ?? '';

/** One labelled field: its name over it, a line of help under it. */
function Field({
  label,
  help,
  secret,
  value,
  placeholder,
  onChange,
  first,
}: {
  label: string;
  help?: string;
  secret?: boolean;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  first?: boolean;
}) {
  const id = useId();
  return (
    <div className="cx-field">
      <label htmlFor={id}>{label}</label>
      <div className="field">
        <input
          id={id}
          type={secret ? 'password' : 'text'}
          spellCheck={false}
          autoComplete="off"
          // biome-ignore lint/a11y/noAutofocus: a form opened on purpose: the keyboard goes to its first field
          autoFocus={first}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {help ? <small>{help}</small> : null}
    </div>
  );
}

/** Connecting one service: its fields, where to make its key, and Connect, which tries the key before keeping it. A
 *  tracker connected is known at once wherever the trackers show (`model/issue-connections.ts`); `connected` is for
 *  what else its place does then. */
export function ConnectForm({
  service,
  connected,
  cancel,
}: {
  service: Service;
  connected?: () => void;
  cancel?: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const value = (key: string) => values[key] ?? '';
  const set = (key: string) => (next: string) => setValues({ ...values, [key]: next });
  const needed = service === 'jira' ? ['site', 'email', 'token'] : service === 'linear' ? ['key'] : ['token'];
  const ready = needed.every((key) => value(key).trim()) && !busy;

  const connect = async () => {
    const bridge = shell();
    if (!bridge || !ready) return;
    setBusy(true);
    const failed = (code: string) => {
      setBusy(false);
      setWrong(connectionWords(code));
    };
    try {
      if (service === 'github') {
        const outcome = await bridge.github.connect(value('token'));
        if ('failed' in outcome) return failed(outcome.failed);
      } else {
        const outcome = await bridge.issues.connect(service, values);
        if ('failed' in outcome) return failed(outcome.failed);
        issueConnectionChanged(service, outcome.done);
      }
    } catch {
      return failed('issues_failed');
    }
    setBusy(false);
    setWrong(null);
    toast(`${names[service]} connected`);
    connected?.();
  };

  const help: Record<Service, { url: string; words: string }> = {
    github: { url: 'https://github.com/settings/tokens', words: 'Make a token on GitHub' },
    linear: { url: 'https://linear.app/settings/account/security', words: 'Make a key in Linear' },
    jira: { url: 'https://id.atlassian.com/manage-profile/security/api-tokens', words: 'Make a token in Atlassian' },
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Return in any of its fields connects, as a form's would
    <div
      className="cx-form"
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void connect();
        }
      }}
    >
      {service === 'github' ? (
        <Field
          first
          label="Personal access token"
          secret
          placeholder="ghp_… or github_pat_…"
          help="It signs in this computer’s GitHub CLI, which keeps it. Give it the repo scope."
          value={value('token')}
          onChange={set('token')}
        />
      ) : null}
      {service === 'linear' ? (
        <Field
          first
          label="Personal API key"
          secret
          placeholder="lin_api_…"
          help="Settings → Account → Security & access in Linear."
          value={value('key')}
          onChange={set('key')}
        />
      ) : null}
      {service === 'jira' ? (
        <>
          <Field first label="Site" placeholder="acme.atlassian.net" value={value('site')} onChange={set('site')} />
          <Field
            label="Email"
            placeholder="The email you sign in to Jira with"
            value={value('email')}
            onChange={set('email')}
          />
          <Field
            label="API token"
            secret
            placeholder="Your Atlassian API token"
            value={value('token')}
            onChange={set('token')}
          />
        </>
      ) : null}
      {wrong ? <p className="cx-wrong">{wrong}</p> : null}
      <div className="cx-foot">
        <button type="button" className="link" onClick={() => shell()?.openOutside(help[service].url)}>
          {help[service].words}
          <Icon name="open" size="sm" />
        </button>
        <span className="grow" />
        {cancel ? (
          <Button kind="quiet" small onClick={cancel}>
            Cancel
          </Button>
        ) : null}
        <Button kind="pri" small disabled={!ready} onClick={() => void connect()}>
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
    </div>
  );
}

/** Settings' Connections: each service, as whom it is connected, and connecting or disconnecting it. */
export function ConnectionsSettings() {
  const known = useStore(issueConnections, (state) => state);
  const issues = known === 'unanswered' ? null : known;
  const [open, setOpen] = useState<Service | null>(null);
  const bridge = shell();
  // GitHub's state as last read at once, and read again behind it: the GitHub CLI takes a moment to answer.
  const { value, again } = useKept<GitHubState>(
    bridge ? 'github' : null,
    () => bridge?.github.state() ?? Promise.reject(new Error('Murmello’s app isn’t there to ask.')),
    { lasting: true },
  );
  const github = value ?? null;

  const read = () => {
    readIssueConnections();
    void again();
  };
  const disconnect = (tracker: Tracker) => () =>
    void bridge?.issues.disconnect(tracker).then(
      (left) => issueConnectionChanged(tracker, left),
      () => toast(`${names[tracker]} couldn’t be disconnected.`),
    );
  useEffect(readIssueConnections, []);

  if (!bridge) return <p className="lede">Connections are kept by Murmello’s app. Open it to connect them.</p>;

  const row = (service: Service, state: { on: boolean; says: string }, disconnect: (() => void) | null) => (
    <li key={service} className={cx('cx-row', open === service && 'open')}>
      <div className="cx-row-head">
        <span className={cx('cx-light', state.on && 'on')} />
        <span className="grow said">
          <b>{names[service]}</b>
          <small>{state.says}</small>
        </span>
        {state.on && disconnect ? (
          <Button kind="quiet" small onClick={disconnect}>
            Disconnect
          </Button>
        ) : null}
        {!state.on && open !== service ? (
          <Button kind="sec" small onClick={() => setOpen(service)}>
            {service === 'github' ? 'Add a token' : 'Connect'}
          </Button>
        ) : null}
      </div>
      {open === service ? (
        <ConnectForm
          service={service}
          cancel={() => setOpen(null)}
          connected={() => {
            setOpen(null);
            read();
          }}
        />
      ) : null}
    </li>
  );

  const githubSays =
    github === null
      ? 'Looking…'
      : github.cli === 'ready'
        ? `Signed in${github.login ? ` as ${github.login}` : ''} through the GitHub CLI`
        : github.cli === 'missing'
          ? 'The GitHub CLI isn’t installed: brew install gh'
          : 'The GitHub CLI isn’t signed in';

  return (
    <>
      <p className="lede">
        What Murmello reaches for you. GitHub goes through this computer’s GitHub CLI; Linear’s and Jira’s keys are kept
        on this computer, encrypted, and only sent to them. Agents on this computer also get each connected tracker’s
        own tools, so they can read an issue’s comments and update it. Atlassian’s take an API token only where your
        site’s admin has allowed it.
      </p>
      <ul className="list rows cx-list">
        {row('github', { on: github?.cli === 'ready', says: githubSays }, null)}
        {row(
          'linear',
          {
            on: !!issues?.linear,
            says: issues === null ? 'Looking…' : issues.linear ? `Connected as ${issues.linear.name}` : 'Not connected',
          },
          disconnect('linear'),
        )}
        {row(
          'jira',
          {
            on: !!issues?.jira,
            says:
              issues === null
                ? 'Looking…'
                : issues.jira
                  ? `Connected as ${issues.jira.name} on ${issues.jira.site.replace(/^https:\/\//, '')}`
                  : 'Not connected',
          },
          disconnect('jira'),
        )}
      </ul>
    </>
  );
}
