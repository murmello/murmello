import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { effortsNamed, ModelMenu } from '../agent/ModelMenu.tsx';
import { SignInAsk } from '../agent/ProfileSignIn.tsx';
import { cx, Empty, Icon } from '../kit.tsx';
import { splitCommand } from '../lib/command.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { keepReading, keptReading, useKept } from '../model/kept.ts';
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

const NO_PROFILES: Profile[] = [];

const firstMode = (runtime: Runtime | undefined) => runtime?.defaultMode || runtime?.modes[0]?.id || '';

const COMMAND_KEPT = 'new-agent.command';
const FIRST_COMMAND = 'claude';

const firstRuntime = (runtimes: Runtime[]) => {
  const installed = runtimes.filter((each) => each.installed);
  return (installed.find((each) => each.surface === 'terminal') ?? installed[0] ?? runtimes[0])?.type ?? '';
};

const MOST_FIRST_WORDS = 60;

function firstWords(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  if (line.length <= MOST_FIRST_WORDS) return line;
  const cut = line.slice(0, MOST_FIRST_WORDS);
  const word = cut.lastIndexOf(' ');
  return `${(word > MOST_FIRST_WORDS / 2 ? cut.slice(0, word) : cut).trimEnd()}…`;
}

export function NewAgent() {
  const source = useSource();
  const runtimes = useWorld((world) => world.runtimes);
  const folders = useStore(ui, (state) => state.folders);
  const machines = useWorld((world) => world.machines);
  const reached = machines.filter((each) => each.state === 'ready');
  const [machine, setMachine] = useState('this');
  const here = machine === 'this';
  const field = useRef<HTMLTextAreaElement>(null);

  const task = useStore(ui, (state) => state.firstDraft);
  const [name, setName] = useState('');
  const asked = useStore(ui, (state) => state.replyAsked);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each asking counts up, and that is what it answers
  useEffect(() => {
    field.current?.focus();
  }, [asked]);
  const [picked, setRuntime] = useState<string | null>(null);
  const runtime = picked ?? firstRuntime(runtimes);
  const shown = runtimes.find((each) => each.type === runtime);
  const inTerminal = shown?.surface === 'terminal';
  const [command, setCommand] = useState(() => keptReading<string>(COMMAND_KEPT, true) ?? FIRST_COMMAND);
  const words = splitCommand(command);
  const [mode, setMode] = useState(() => firstMode(shown));
  const [model, setModel] = useState<string | null>(null);
  const [effort, setEffort] = useState<string | null>(null);
  const listedModels = shown?.models ?? [];
  const modelNow = listedModels.find((each) => each.id === model) ?? listedModels[0];
  const [folder, setFolder] = useState(folders.this?.[0] ?? '~');
  const pickMachine = (next: string) => {
    setMachine(next);
    setFolder(folders[next]?.[0] ?? '~');
  };
  const last = useStore(ui, (state) => state.started);
  const [apart, setApart] = useState(last.apart);
  const [base, setBase] = useState<string | null>(null);
  const [known, setKnown] = useState<{ current: string | null; branches: string[] }>({ current: null, branches: [] });
  const [finish, setFinish] = useState<Finish>(last.finish);
  const [repository, setRepository] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const answer = (found: string | null) => {
      if (current) setRepository(found);
    };
    if (here) source.repository(tidyFolder(folder)).then(answer, () => answer(null));
    else answer(tidyFolder(folder));
    return () => {
      current = false;
    };
  }, [source, folder, here]);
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
  const listed = useKept<Profile[]>(profilesKept(machine), () => source.profiles.list(machine), { lasting: true });
  const profiles = useMemo(() => (listed.value ?? NO_PROFILES).filter((each) => !each.workspace), [listed.value]);
  const [profile, setProfile] = useState(OWN_PROFILE);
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
  const alter = listed.change;
  const changeProfile = useCallback(
    (now: Profile) => {
      noteProfile(machine, now);
      alter((before) => before.map((each) => (each.id === now.id ? now : each)));
    },
    [machine, alter],
  );
  const [starting, setStarting] = useState(false);
  const [sandboxed, setSandboxed] = useState(false);

  const apartHere = apart && repository !== null;
  const usable = Boolean(shown?.installed && shown.usable);
  const given = inTerminal ? words.length > 0 : Boolean(task.trim());
  const ready = usable && Boolean(folder.trim()) && given && !starting;
  const unguarded = mode === 'bypass' && !(sandboxed && shown?.sandbox);

  const pickRuntime = (next: string) => {
    setRuntime(next);
    setMode(firstMode(runtimes.find((each) => each.type === next)));
    setModel(null);
    setEffort(null);
  };

  const start = () => {
    if (!ready) return;
    setStarting(true);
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
        ...(inTerminal ? { command: words } : {}),
      })
      .then(
        (agent) => {
          if (inTerminal) keepReading(COMMAND_KEPT, command.trim(), true);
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

  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    start();
  };

  return (
    <>
      <header className="ih under-corner">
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
            placeholder={inTerminal ? 'What should it do? Left empty, it only starts.' : 'What should it do?'}
            aria-label="What should it do?"
            onChange={(event) => setFirstDraft(event.target.value)}
            onKeyDown={key}
          />
          <div className="tools">
            <div className="task-tools">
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
        {apartHere || inTerminal || (shown && !usable) || unguarded || signedOut ? (
          <div className="draft-more">
            {inTerminal ? (
              <label className="kv-in">
                <span>Runs</span>
                <span className="field sm mono">
                  <input
                    type="text"
                    spellCheck={false}
                    value={command}
                    placeholder={FIRST_COMMAND}
                    aria-label="The program it runs in its terminal, with its arguments"
                    onChange={(event) => setCommand(event.target.value)}
                  />
                </span>
              </label>
            ) : null}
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
