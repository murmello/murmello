import { useCallback, useEffect, useState } from 'react';
import { Button, Icon } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import {
  noteProfile,
  OWN_PROFILE,
  PROFILE_RUNTIME,
  type Profile,
  refreshProfile,
  useKnownProfile,
} from '../model/profiles.ts';
import type { Agent } from '../model/types.ts';
import { useSource } from '../world.tsx';

/**
 * Signing a profile in, wherever it is asked for: on its card among the agent profiles, over the reply box of an agent on it,
 * and where a new agent is made on it. The sign-in is Claude Code's own, finished in a browser.
 */

/** What went wrong, in the words it came with. */
const saying = (problem: unknown, otherwise: string) => (problem instanceof Error ? problem.message : otherwise);

/** Starting and giving up a profile's sign-in. While one is under way the profile is read again until Claude Code is
 *  done (signed in, given up, or out of time), and each reading is handed to `change`. */
export function useSignIn(machine: string, profile: Profile, change: (profile: Profile) => void) {
  const source = useSource();
  const [busy, setBusy] = useState(false);
  const { id } = profile;
  const underWay = profile.signIn !== null;

  useEffect(() => {
    if (!underWay) return;
    const timer = window.setInterval(() => {
      source.profiles.read(machine, id).then(
        (now) => {
          if (!now.signIn)
            toast(now.account?.signedIn ? `${now.name} is signed in.` : 'The sign-in ended before it was done.');
          change(now);
        },
        () => {},
      );
    }, 2000);
    return () => window.clearInterval(timer);
  }, [source, machine, id, underWay, change]);

  const reread = () => source.profiles.read(machine, id).then(change, () => {});
  const start = () => {
    setBusy(true);
    source.profiles
      .signIn(machine, id)
      .then(
        (url) => {
          // Claude Code opened a browser where it runs: for another machine, the page is opened on this one.
          if (machine !== 'this' && url) source.profiles.open(url);
          change({ ...profile, signIn: { url } });
        },
        (problem: unknown) => toast(saying(problem, 'The sign-in couldn’t be started.')),
      )
      .finally(() => setBusy(false));
  };
  const cancel = () => void source.profiles.cancelSignIn(machine, id).then(reread, reread);
  return { busy, start, cancel };
}

/** A sign-in under way. On this computer Claude Code opened the browser itself; for another machine the page opens
 *  here, and ends with a code to paste back. */
export function SigningIn({ machine, profile, cancel }: { machine: string; profile: Profile; cancel: () => void }) {
  const source = useSource();
  const [code, setCode] = useState('');
  const url = profile.signIn?.url ?? null;
  const give = () => {
    if (!code.trim()) return;
    source.profiles.giveCode(machine, profile.id, code.trim()).then(
      () => {
        setCode('');
        toast('Checking the code.');
      },
      (problem: unknown) => toast(saying(problem, 'The code couldn’t be given.')),
    );
  };
  return (
    <div className="profile-signin">
      <p>
        {machine === 'this'
          ? 'Finish signing in in your browser. If the page ends with a code, paste it here.'
          : 'Sign in on the page that opened in your browser, then paste the code it ends with here.'}
      </p>
      <div className="row-gap">
        <div className="field sm grow">
          <input
            type="text"
            aria-label="The code the sign-in page showed"
            placeholder="Code from the page"
            value={code}
            maxLength={1024}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') give();
            }}
          />
        </div>
        <Button kind="sec" small disabled={!code.trim()} onClick={give}>
          Send code
        </Button>
      </div>
      <div className="row-gap">
        {url ? (
          <>
            <Button kind="quiet" small icon="open" onClick={() => source.profiles.open(url)}>
              Open the page again
            </Button>
            <Button
              kind="quiet"
              small
              icon="copy"
              onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Address copied.'))}
            >
              Copy its address
            </Button>
          </>
        ) : (
          <span>Waiting for Claude Code to say where to sign in.</span>
        )}
        <span className="grow" />
        <Button kind="quiet" small onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A signed-out profile, said where an agent on it is made or written to, with the way to sign it in right there:
 *  what it means for the agent and a Sign in button, then the sign-in itself while it is under way. */
export function SignInAsk({
  machine,
  profile,
  change,
  whose,
}: {
  machine: string;
  profile: Profile;
  change: (profile: Profile) => void;
  /** The agent that can't answer, in words: `this agent`, `the agent`. */
  whose: string;
}) {
  const { busy, start, cancel } = useSignIn(machine, profile, change);
  if (profile.signIn) return <SigningIn machine={machine} profile={profile} cancel={cancel} />;
  return (
    <div className="signin-ask">
      <Icon name="lock" size="sm" />
      <span className="grow">
        {profile.own
          ? `Claude Code isn’t signed in on this machine, so ${whose} can’t answer yet.`
          : `${profile.name} isn’t signed in, so ${whose} can’t answer yet.`}
      </span>
      <Button kind="pri" small disabled={busy} onClick={start}>
        Sign in
      </Button>
    </div>
  );
}

/** Over an agent's reply box while the profile it is on is signed out: the box stands on the strip's foot. Nothing
 *  shows for a signed-in profile, for one not read yet, or for an agent of another coding agent. */
export function ProfileSignInLine({ agent }: { agent: Agent }) {
  const source = useSource();
  const { machine } = agent;
  const id = agent.profile ?? OWN_PROFILE;
  const profiled = agent.runtime === PROFILE_RUNTIME;
  const profile = useKnownProfile(machine, id);
  useEffect(() => {
    if (profiled) refreshProfile(source.profiles, machine, id);
  }, [source, machine, id, profiled]);
  const change = useCallback((now: Profile) => noteProfile(machine, now), [machine]);
  if (!profiled || profile?.account?.signedIn !== false) return null;
  return (
    <div className="signin-line" role="group" aria-label={`Sign in to ${profile.own ? 'Claude Code' : profile.name}`}>
      <SignInAsk machine={machine} profile={profile} change={change} whose="this agent" />
    </div>
  );
}
