import { type KeyboardEvent, useCallback, useId, useState } from 'react';
import { SigningIn, useSignIn } from '../agent/ProfileSignIn.tsx';
import { Button, Empty, Icon, State, type Tone } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { setUpMessage } from '../model/profile-setup.ts';
import {
  accountWords,
  holdsParts,
  noteProfile,
  PROFILE_RUNTIME,
  type Profile,
  profilesKept,
} from '../model/profiles.ts';
import { go } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';

/** What went wrong, in the words it came with. */
const saying = (problem: unknown, otherwise: string) => (problem instanceof Error ? problem.message : otherwise);

/** A profile's name, renamed in place: Return keeps the new one, Escape the old. */
function Name({ profile, editing, keep }: { profile: Profile; editing: boolean; keep: (name: string | null) => void }) {
  const [typed, setTyped] = useState(profile.name);
  if (!editing) return <h2 className="clip">{profile.name}</h2>;
  const done = () => keep(typed.trim() && typed.trim() !== profile.name ? typed.trim() : null);
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') done();
    if (event.key === 'Escape') keep(null);
  };
  return (
    <div className="field sm">
      <input
        type="text"
        // biome-ignore lint/a11y/noAutofocus: renaming was asked for: the keyboard goes where the name is typed
        autoFocus
        aria-label={`A new name for ${profile.name}`}
        value={typed}
        maxLength={80}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={key}
        onBlur={done}
      />
    </div>
  );
}

/** One profile: who it is signed in as, what it holds, and what can be done with it. */
function ProfileCard({
  machine,
  profile,
  change,
  gone,
}: {
  machine: string;
  profile: Profile;
  change: (profile: Profile) => void;
  gone: (id: string) => void;
}) {
  const source = useSource();
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const signedIn = profile.account?.signedIn === true;
  const underWay = profile.signIn !== null;
  const refused = (otherwise: string) => (problem: unknown) => toast(saying(problem, otherwise));
  const { busy: starting, start: signIn, cancel } = useSignIn(machine, profile, change);

  const reread = () => source.profiles.read(machine, profile.id).then(change, () => {});
  const signOut = () =>
    void source.profiles
      .signOut(machine, profile.id)
      .then(() => toast(`${profile.name} is signed out.`), refused('It couldn’t be signed out.'))
      .then(reread);
  const rename = (name: string | null) => {
    setRenaming(false);
    if (name) source.profiles.rename(machine, profile.id, name).then(change, refused('It couldn’t be renamed.'));
  };
  const remove = () => {
    setBusy(true);
    source.profiles
      .remove(machine, profile.id)
      .then(() => gone(profile.id), refused('The profile couldn’t be deleted.'))
      .finally(() => {
        setBusy(false);
        setRemoving(false);
      });
  };
  // A chat with an agent on the profile, in the profile's own folder: what it changes there is the profile. It is
  // asked at once, so the chat opens on what the profile holds and what can be set up.
  const setUp = () => {
    setBusy(true);
    source
      .createAgent({
        task: setUpMessage(profile),
        name: `Set up ${profile.own ? 'my Claude Code' : profile.name}`,
        runtime: PROFILE_RUNTIME,
        machine,
        folder: profile.directory,
        worktree: false,
        forgetFolder: true,
        ...(profile.own ? {} : { profile: profile.id }),
      })
      .then((agent) => go({ screen: 'agent', agent }), refused('The chat couldn’t be started.'))
      .finally(() => setBusy(false));
  };
  const pick = (what: string) => {
    if (what === 'rename') setRenaming(true);
    if (what === 'sign-in') signIn();
    if (what === 'sign-out') signOut();
    if (what === 'delete') setRemoving(true);
  };

  const tone: Tone = underWay ? 'working' : signedIn ? 'idle' : 'off';
  const state = underWay ? 'Signing in' : signedIn ? 'Signed in' : profile.account ? 'Not signed in' : 'Not known';
  const parts = holdsParts(profile.holds);
  // The person's own sign-in is their Claude Code's: nothing here signs it out, renames it or deletes it. The
  // Workspace agent's profile is the engine's own: it signs in and out, and is never renamed or deleted.
  const kept = !profile.workspace;
  const more = profile.own
    ? []
    : [
        ...(kept ? [{ id: 'rename', name: 'Rename', icon: 'edit' }] : []),
        ...(signedIn && !underWay
          ? [
              { id: 'sign-in', name: 'Sign in as someone else', icon: 'reload' },
              { id: 'sign-out', name: 'Sign out', icon: 'lock' },
            ]
          : []),
        ...(kept
          ? [{ id: 'delete', name: 'Delete', note: 'Its settings folder goes with it', icon: 'x', danger: true }]
          : []),
      ];
  return (
    <section className="isle pad profile" aria-label={profile.name}>
      <header className="ch">
        <span className="tile">
          <Icon name={profile.workspace ? 'chat' : 'profiles'} size="lg" />
        </span>
        <div className="grow">
          <Name profile={profile} editing={renaming} keep={rename} />
          <small className="clip">
            {profile.own
              ? 'Your own settings, as Claude Code has them outside Murmello'
              : profile.workspace
                ? 'The side chat that sees and directs your agents. Always here'
                : 'A settings folder of its own'}
          </small>
        </div>
        <State tone={tone}>{state}</State>
        {more.length ? (
          <Picker look="icon" label={`More for ${profile.name}`} value={null} onPick={pick} options={more} />
        ) : null}
      </header>
      {removing ? (
        <div className="row-gap machine-note">
          <span className="grow">
            {profile.agents
              ? `${profile.name} has ${profile.agents === 1 ? 'an agent' : `${profile.agents} agents`} on it, archived ones included. Delete ${profile.agents === 1 ? 'it' : 'them'} first.`
              : `Delete ${profile.name}? Its settings, skills and plugins are removed from this machine, and it is signed out.`}
          </span>
          <Button kind="quiet" small onClick={() => setRemoving(false)}>
            Keep it
          </Button>
          {profile.agents ? null : (
            <Button kind="sec" small className="danger" disabled={busy} onClick={remove}>
              Delete
            </Button>
          )}
        </div>
      ) : null}
      {underWay ? <SigningIn machine={machine} profile={profile} cancel={cancel} /> : null}
      <dl className="kv">
        <dt>Account</dt>
        <dd>{accountWords(profile)}</dd>
        <dt>Holds</dt>
        <dd>{parts.length ? parts.join(' · ') : 'Nothing set up yet'}</dd>
        <dt>Agents</dt>
        <dd>{profile.agents ? `${profile.agents} on it` : 'None on it yet'}</dd>
        <dt>Folder</dt>
        <dd className="mono" data-tip={profile.directory}>
          {profile.directory}
        </dd>
      </dl>
      <footer className="profile-foot">
        {source.profiles.shows(machine) ? (
          <Button kind="quiet" small icon="folder" onClick={() => source.profiles.show(profile)}>
            Show folder
          </Button>
        ) : null}
        {/* An agent on the Workspace agent's profile is the side chat itself: it is set up from there. */}
        {profile.workspace ? null : (
          <Button
            kind="sec"
            small
            icon="chat"
            disabled={busy || !signedIn}
            data-tip={signedIn ? undefined : 'Sign it in first: its agent answers as whoever it is signed in as'}
            onClick={setUp}
          >
            Set up in a chat
          </Button>
        )}
        {!signedIn && profile.account && !underWay ? (
          <Button kind="pri" small disabled={busy || starting} onClick={signIn}>
            Sign in
          </Button>
        ) : null}
      </footer>
    </section>
  );
}

/** A new profile, named and started empty or as a copy of one there is. */
function NewProfile({
  machine,
  profiles,
  made,
  close,
}: {
  machine: string;
  profiles: Profile[];
  made: (profile: Profile) => void;
  close: () => void;
}) {
  const source = useSource();
  const [name, setName] = useState('');
  const [from, setFrom] = useState('empty');
  const [making, setMaking] = useState(false);
  const field = useId();
  const ready = Boolean(name.trim()) && !making;
  const make = () => {
    if (!ready) return;
    setMaking(true);
    source.profiles.create(machine, name.trim(), from === 'empty' ? null : from).then(
      (profile) => {
        toast(`${profile.name} is made. Sign it in to use it.`);
        made(profile);
      },
      (problem: unknown) => {
        setMaking(false);
        toast(saying(problem, 'The profile couldn’t be made.'));
      },
    );
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') make();
    if (event.key === 'Escape') close();
  };
  return (
    <section className="isle pad profile" aria-label="New profile">
      <header className="ch">
        <span className="tile">
          <Icon name="plus" size="lg" />
        </span>
        <div className="grow">
          <h2>New profile</h2>
          <small>A settings folder of its own for agents to start from. It signs in on its own.</small>
        </div>
      </header>
      <dl className="kv profile-new">
        <dt>
          <label htmlFor={field}>Name</label>
        </dt>
        <dd>
          <div className="field sm">
            <input
              id={field}
              type="text"
              // biome-ignore lint/a11y/noAutofocus: making one was asked for: the keyboard goes where its name is typed
              autoFocus
              placeholder="What to call it"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={key}
            />
          </div>
        </dd>
        <dt>Starts as</dt>
        <dd>
          <Picker
            label="What the profile starts as"
            value={from}
            onPick={setFrom}
            options={[
              { id: 'empty', name: 'Empty', note: 'Claude Code as it comes' },
              ...profiles.map((each) => ({
                id: each.id,
                name: each.own ? 'A copy of your own' : `A copy of ${each.name}`,
                note: 'Its settings, instructions, skills, plugins and MCP servers; not its conversations or sign-in',
              })),
            ]}
          />
        </dd>
      </dl>
      <footer className="profile-foot">
        <Button kind="quiet" small onClick={close}>
          Cancel
        </Button>
        <Button kind="pri" small disabled={!ready} onClick={make}>
          {making ? 'Making' : 'Make profile'}
        </Button>
      </footer>
    </section>
  );
}

/** A machine's profiles: the person's own first, then the ones made here, and a new one while it is being made. */
function Profiles({ machine, making, close }: { machine: string; making: boolean; close: () => void }) {
  const source = useSource();
  // The list as last read shows at once, and is read again behind it: each profile's sign-in is asked of Claude
  // Code as the list is read, which takes a moment.
  const {
    value: profiles,
    problem,
    again,
    change: alter,
  } = useKept<Profile[]>(
    profilesKept(machine),
    async () => {
      const found = await source.profiles.list(machine);
      for (const each of found) noteProfile(machine, each);
      return found;
    },
    { lasting: true },
  );
  // What a card reads of its profile is kept here and for the rest of the window (an agent's reply box).
  const change = useCallback(
    (profile: Profile) => {
      noteProfile(machine, profile);
      alter((now) => now.map((each) => (each.id === profile.id ? profile : each)));
    },
    [machine, alter],
  );
  const gone = useCallback((id: string) => alter((now) => now.filter((each) => each.id !== id)), [alter]);

  if (!profiles)
    return problem ? (
      <Empty icon="profiles" title="The profiles couldn’t be read" actions={[{ words: 'Try again', run: again }]}>
        {problem}
      </Empty>
    ) : null;
  return (
    <div className="grid3">
      {making ? (
        <NewProfile
          machine={machine}
          // A copy of the Workspace agent's would carry its instructions without its tools: it isn't offered.
          profiles={profiles.filter((each) => !each.workspace)}
          made={(profile) => {
            alter((now) => [...now, profile]);
            close();
          }}
          close={close}
        />
      ) : null}
      {profiles.map((profile) => (
        <ProfileCard machine={machine} profile={profile} change={change} gone={gone} key={profile.id} />
      ))}
    </div>
  );
}

/** The agent profiles: what agents are made on, one machine's at a time. */
export function AgentProfiles() {
  const reached = useWorld((world) => world.machines).filter((each) => each.state === 'ready');
  const [picked, setPicked] = useState('this');
  // A machine lost while it shows gives way to this one.
  const machine = reached.some((each) => each.id === picked) ? picked : 'this';
  const [making, setMaking] = useState(false);
  return (
    <div className="isles">
      <section className="isle machines" aria-label="Agent profiles">
        <header className="ih under-corner">
          <h2>Agent profiles</h2>
          <span className="grow" />
          {reached.length > 1 ? (
            <Picker
              label="The machine whose profiles show"
              value={machine}
              icon="machines"
              options={reached.map((each) => ({
                id: each.id,
                name: each.name,
                ...(each.host ? { note: each.host } : {}),
              }))}
              onPick={(next) => {
                setPicked(next);
                setMaking(false);
              }}
            />
          ) : null}
          <Button kind="sec" small icon="plus" onClick={() => setMaking(true)}>
            New profile
          </Button>
        </header>
        <div className="cbody">
          <Profiles machine={machine} making={making} close={() => setMaking(false)} key={machine} />
        </div>
      </section>
    </div>
  );
}
