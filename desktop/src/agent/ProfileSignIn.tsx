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

const saying = (problem: unknown, otherwise: string) => (problem instanceof Error ? problem.message : otherwise);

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

export function SignInAsk({
  machine,
  profile,
  change,
  whose,
}: {
  machine: string;
  profile: Profile;
  change: (profile: Profile) => void;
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
