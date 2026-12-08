import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { effortsNamed, ModelMenu } from '../agent/ModelMenu.tsx';
import { SignInAsk } from '../agent/ProfileSignIn.tsx';
import { cx, Empty, Icon } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import {
  accountWords,
  noteProfile,
  OWN_PROFILE,
  PROFILE_RUNTIME,
  type Profile,
  profilesKept,
} from '../model/profiles.ts';
import { useStore } from '../model/store.ts';
import type { Runtime, WorktreeAsk } from '../model/types.ts';
import { go, rememberStart, setFirstDraft, ui } from '../model/ui.ts';
import { type Finish, finishes } from '../model/worktree.ts';
import { PanelRoom } from '../window/PanelButton.tsx';
import { useSource, useWorld } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';

/** No profiles: a machine whose list was never read, or whose engine has none. */
const NO_PROFILES: Profile[] = [];

/** The mode an agent of a coding agent begins in: its own default. */
const firstMode = (runtime: Runtime | undefined) => runtime?.defaultMode || runtime?.modes[0]?.id || '';

/** The most of a first message that names its agent. */
const MOST_FIRST_WORDS = 60;

/** A message's first line as a name, cut at a word where it is long: what its agent is called until its session has a
 *  title of its own. */
function firstWords(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  if (line.length <= MOST_FIRST_WORDS) return line;
  const cut = line.slice(0, MOST_FIRST_WORDS);
  const word = cut.lastIndexOf(' ');
  return `${(word > MOST_FIRST_WORDS / 2 ? cut.slice(0, word) : cut).trimEnd()}…`;
}

/** A conversation with no agent yet: its head, where the agent's name will be, the room its conversation will fill,
 *  and the box its first message is typed in, with how and where the agent runs. Everything starts on a sensible
 *  choice (the first coding agent installed, the folder used last, a worktree of its own in a repository), so typing
 *  what it should do and pressing Return is enough: that message makes the agent and is the first it reads. */
export function NewAgent() {
  const source = useSource();
  const runtimes = useWorld((world) => world.runtimes);
  const folders = useStore(ui, (state) => state.folders);
  const machines = useWorld((world) => world.machines);
  const reached = machines.filter((each) => each.state === 'ready');
  const [machine, setMachine] = useState('this');
  const here = machine === 'this';
  const field = useRef<HTMLTextAreaElement>(null);

  const installed = runtimes.filter((each) => each.installed);
  // What is typed stays while the person looks elsewhere, until it is sent.
  const task = useStore(ui, (state) => state.firstDraft);
  const [name, setName] = useState('');
  // New agent asked for again, from anywhere, puts the keyboard back in the box.
  const asked = useStore(ui, (state) => state.replyAsked);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each asking counts up, and that is what it answers
  useEffect(() => {
    field.current?.focus();
  }, [asked]);
  const [runtime, setRuntime] = useState(installed[0]?.type ?? runtimes[0]?.type ?? '');
  const shown = runtimes.find((each) => each.type === runtime);
  const [mode, setMode] = useState(() => firstMode(shown));
  // Its first model and effort: its coding agent's own default until one is picked.
  const [model, setModel] = useState<string | null>(null);
  const [effort, setEffort] = useState<string | null>(null);
  const listedModels = shown?.models ?? [];
  const modelNow = listedModels.find((each) => each.id === model) ?? listedModels[0];
  // It starts where the last agent on its machine did.
  const [folder, setFolder] = useState(folders.this?.[0] ?? '~');
  const pickMachine = (next: string) => {
    setMachine(next);
    setFolder(folders[next]?.[0] ?? '~');
  };
  // It keeps its work apart, in a worktree of its own, unless told not to; the last agent started decides how the next
  // begins.
  const last = useStore(ui, (state) => state.started);
  const [apart, setApart] = useState(last.apart);
  // Its worktree branches from the branch picked (the one checked out in the folder until one is), and the engine names
  // its own branch after the agent, as other apps do: nothing to type.
  const [base, setBase] = useState<string | null>(null);
  const [known, setKnown] = useState<{ current: string | null; branches: string[] }>({ current: null, branches: [] });
  const [finish, setFinish] = useState<Finish>(last.finish);
  const [repository, setRepository] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: string | null) => {
      if (current) setRepository(found);
    };
    // On another machine its folder isn't read from here: a worktree is offered, and the engine there says when the
    // folder is no repository.
    if (here) source.repository(tidyFolder(folder)).then(answer, () => answer(null));
    else answer(tidyFolder(folder));
    return () => {
      current = false;
    };
  }, [source, folder, here]);
  // Its branches, read on this machine; another machine's aren't read from here, and offer its current and default.
  useEffect(() => {
    let current = true;
    setBase(null);
    const none = { current: null, branches: [] };
    if (here && repository !== null)
      source.branches(tidyFolder(folder)).then(
        (found) => current && setKnown(found),
        () => current && setKnown(none),
      );
    else setKnown(none);
    return () => {
      current = false;
    };
  }, [source, folder, here, repository]);
  // The profile it is made on: its machine's, as last read and read again as the machine is picked; the person's own
  // until another is. An engine without profiles (an older one on another machine) offers none.
  const listed = useKept<Profile[]>(profilesKept(machine), () => source.profiles.list(machine), { lasting: true });
  // The Workspace agent's profile is the engine's to put an agent on: it isn't offered.
  const profiles = useMemo(() => (listed.value ?? NO_PROFILES).filter((each) => !each.workspace), [listed.value]);
  const [profile, setProfile] = useState(OWN_PROFILE);
  // A profile's own folder is no project: an agent last started there to set it up isn't where the next starts. Looked
  // at once for each machine, when its profiles are known, so a folder typed after that stays.
  const looked = useRef<string | null>(null);
  useEffect(() => {
    if (looked.current !== machine) setProfile(OWN_PROFILE);
    if (!profiles.length || looked.current === machine) return;
    looked.current = machine;
    const settings = (each: string) => profiles.some((kept) => kept.directory === each);
    setFolder((now) =>
      settings(now) ? ((ui.get().folders[machine] ?? []).find((each) => !settings(each)) ?? '~') : now,
    );
  }, [machine, profiles]);
  const madeOn = runtime === PROFILE_RUNTIME ? profiles.find((each) => each.id === profile) : undefined;
  const signedOut = madeOn?.account?.signedIn === false;
  // What signing it in here reads of it: kept in the sheet, and for the rest of the window.
  const alter = listed.change;
  const changeProfile = useCallback(
    (now: Profile) => {
      noteProfile(machine, now);
      alter((before) => before.map((each) => (each.id === now.id ? now : each)));
    },
    [machine, alter],
  );
  const [starting, setStarting] = useState(false);
  // Sandboxed only when asked, and only where its coding agent offers it.
  const [sandboxed, setSandboxed] = useState(false);

  // Outside a repository there is no worktree: an agent there works in the folder as it is.
  const apartHere = apart && repository !== null;
  const usable = Boolean(shown?.installed && shown.usable);
  const ready = usable && Boolean(folder.trim()) && Boolean(task.trim()) && !starting;
  // Bypass permissions with nothing around it: said plainly before it starts.
  const unguarded = mode === 'bypass' && !(sandboxed && shown?.sandbox);

  // Another coding agent begins in its own mode.
  const pickRuntime = (next: string) => {
    setRuntime(next);
    setMode(firstMode(runtimes.find((each) => each.type === next)));
    setModel(null);
    setEffort(null);
  };

  const start = () => {
    if (!ready) return;
    setStarting(true);
    // A branch picked by its name, else the folder's current one (or, outside this machine, as the engine reads it).
    const from: WorktreeAsk['base'] =
      base === null || base === 'current' ? 'current' : base === 'default' ? 'default' : { branch: base };
    const worktree = apartHere ? { base: from, branch: '', finish, method: last.method } : false;
    source
      .createAgent({
        task,
        name: name.trim() || null,
        title: firstWords(task),
        runtime,
        machine,
        ...(mode ? { mode } : {}),
        folder: tidyFolder(folder),
        worktree,
        ...(sandboxed && shown?.sandbox ? { sandbox: true } : {}),
        ...(model || effort ? { model: { ...(model ? { model } : {}), ...(effort ? { effort } : {}) } } : {}),
        ...(madeOn && !madeOn.own ? { profile: madeOn.id } : {}),
      })
      .then(
        (agent) => {
          rememberStart({ apart, finish: apart ? finish : last.finish, method: last.method });
          setFirstDraft('');
          go({ screen: 'agent', agent });
        },
        (problem: unknown) => {
          setStarting(false);
          toast(problem instanceof Error ? problem.message : "The agent couldn't be started.");
        },
      );
  };

  // Return sends, as in any conversation's box; with Shift it is a new line.
  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    start();
  };

  return (
    <>
      <header className="ih under-corner">
        {/* Where its name will be: typed here, it is the person's own; left empty, what it is asked names it. */}
        <input
          id="new-agent-name"
          className="head-name"
          type="text"
          value={name}
          maxLength={80}
          placeholder="New agent"
          aria-label="Its name, or empty to name it after what it is asked"
          data-tip="Its name: left empty, it is named after what it is asked"
          onChange={(event) => setName(event.target.value)}
        />
        <PanelRoom />
      </header>
      <div className="home-start">
        <Empty icon="new" title="Start a new agent">
          Say what it should do. It works in its folder on its own, with its changes, shells and files beside it.
        </Empty>
      </div>
      <div className="composer draft">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a press on the box around the field only puts the keyboard in the field, which the keyboard reaches directly */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: a press on the box around the field only puts the keyboard in the field, which the keyboard reaches directly */}
        <div className="box task" onClick={(event) => event.target === event.currentTarget && field.current?.focus()}>
          {/* Where it works, over what it is asked, so how it runs fits one row under it. */}
          <div className="task-where">
            <FolderField
              id="new-agent-folder"
              value={folder}
              onChange={setFolder}
              used={(folders[machine] ?? []).filter((each) => !profiles.some((kept) => kept.directory === each))}
              choose={here}
              machine={machine}
            />
            {reached.length > 1 ? (
              <Picker
                label="Machine"
                value={machine}
                icon="machines"
                options={reached.map((each) => ({
                  id: each.id,
                  name: each.name,
                  ...(each.host ? { note: each.host } : {}),
                }))}
                onPick={pickMachine}
              />
            ) : null}
          </div>
          <textarea
            ref={field}
            rows={1}
            // biome-ignore lint/a11y/noAutofocus: the page a new agent starts on: the keyboard goes where its typing goes
            autoFocus
            value={task}
            placeholder="What should it do?"
            aria-label="What should it do?"
            onChange={(event) => setFirstDraft(event.target.value)}
            onKeyDown={key}
          />
          <div className="tools">
            <div className="task-tools">
              {/* The only coding agent there is needs no picking: what is wrong with it is said under the box. */}
              {runtimes.length > 1 ? (
                <Picker
                  label="Coding agent"
                  value={runtime}
                  options={runtimes.map((each) => ({
                    id: each.type,
                    name: each.name,
                    note: each.installed ? `Version ${each.installed}` : 'Not installed',
                  }))}
                  onPick={pickRuntime}
                />
              ) : null}
              {runtime === PROFILE_RUNTIME && profiles.length > 1 ? (
                <Picker
                  label="The profile it is made on"
                  value={profile}
                  icon="profiles"
                  options={profiles.map((each) => ({
                    id: each.id,
                    name: each.own ? 'Your own' : each.name,
                    note: accountWords(each),
                  }))}
                  onPick={setProfile}
                />
              ) : null}
              {listedModels.length ? (
                <ModelMenu
                  models={listedModels}
                  model={model}
                  efforts={effortsNamed(modelNow?.efforts ?? [])}
                  effort={effort}
                  fast={null}
                  defaultEffort
                  onModel={(picked) => {
                    setModel(picked);
                    // An effort the new model doesn't offer goes back to its default.
                    const offered = listedModels.find((each) => each.id === picked)?.efforts ?? [];
                    if (effort && !offered.includes(effort)) setEffort(null);
                  }}
                  onEffort={(picked) => setEffort(picked || null)}
                  onFast={() => {}}
                />
              ) : null}
              {shown?.modes.length ? (
                <Picker
                  label="What it may do without asking"
                  value={mode}
                  options={shown.modes.map((each) => ({
                    id: each.id,
                    name: each.name,
                    note: each.means,
                    danger: each.id === 'bypass',
                  }))}
                  onPick={setMode}
                />
              ) : null}
              {repository !== null ? (
                <button
                  type="button"
                  className={cx('chip pick', apart && 'on')}
                  aria-pressed={apart}
                  data-tip={
                    apart
                      ? `Its own worktree: a copy on a branch of its own, so ${repository} stays as it is until you land it`
                      : 'It edits your folder directly, on the branch checked out there'
                  }
                  onClick={() => setApart(!apart)}
                >
                  <Icon name="worktree" size="sm" />
                  Worktree
                </button>
              ) : null}
              {shown?.sandbox ? (
                <button
                  type="button"
                  className={cx('chip pick', sandboxed && 'on')}
                  aria-pressed={sandboxed}
                  data-tip="Its shell commands run confined, and the engine’s own files are out of its reach"
                  onClick={() => setSandboxed(!sandboxed)}
                >
                  <Icon name="lock" size="sm" />
                  Sandboxed
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className="send"
              aria-label={starting ? 'Starting' : 'Start agent'}
              data-tip={starting ? 'Starting' : 'Start agent'}
              data-tip-above=""
              aria-keyshortcuts="Enter"
              disabled={!ready}
              onClick={start}
            >
              <Icon name="return" />
            </button>
          </div>
        </div>
        {apartHere || (shown && !usable) || unguarded || signedOut ? (
          <div className="draft-more">
            {apartHere ? (
              <>
                <span className="kv-in">
                  <span>Branches from</span>
                  <Picker
                    label="The branch its worktree starts from"
                    value={base ?? known.current ?? 'current'}
                    icon="branch"
                    {...(known.branches.length > 8 ? { search: 'Find a branch' } : {})}
                    options={
                      known.branches.length
                        ? known.branches.map((each) => ({
                            id: each,
                            name: each,
                            ...(each === known.current ? { note: 'Checked out in the folder' } : {}),
                          }))
                        : [
                            { id: 'current', name: 'The current branch', note: 'The one checked out in the folder' },
                            { id: 'default', name: 'The default branch', note: 'The repository’s main line' },
                          ]
                    }
                    onPick={setBase}
                  />
                </span>
                <span className="kv-in">
                  <span>When done</span>
                  <Picker
                    label="When it finishes a turn"
                    value={finish}
                    options={finishes}
                    onPick={(id) => setFinish(finishes.find((each) => each.id === id)?.id ?? 'ask')}
                  />
                </span>
              </>
            ) : null}
            {unguarded ? (
              <small className="bad">
                It won’t ask before anything, including deleting files or pushing. Turn on Sandboxed to keep its
                commands inside its folder.
              </small>
            ) : null}
            {signedOut && madeOn ? (
              <div className="draft-signin">
                <SignInAsk machine={machine} profile={madeOn} change={changeProfile} whose="the agent" />
              </div>
            ) : null}
            {shown && !usable ? (
              <small className="bad">
                {shown.installed
                  ? `${shown.name} ${shown.installed} is older than Murmello can drive. Update it, then start the agent.`
                  : `${shown.name} isn’t installed on this machine. Install it, then start the agent.`}
              </small>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
