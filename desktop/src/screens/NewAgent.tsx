import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { cx, Empty, Icon } from '../kit.tsx';
import { commandFor } from '../lib/command.ts';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { agentKinds, kindName, startable, TERMINAL } from '../model/agent-kinds.ts';
import { keepReading, keptReading, useKept } from '../model/kept.ts';
import { type Profile, profilesKept } from '../model/profiles.ts';
import { useStore } from '../model/store.ts';
import type { WorktreeAsk } from '../model/types.ts';
import { go, rememberStart, setFirstDraft, ui } from '../model/ui.ts';
import { type Finish, finishes } from '../model/worktree.ts';
import { PanelRoom } from '../window/PanelButton.tsx';
import { useSource, useWorld } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';
import { showSettings } from './Settings.tsx';

const NO_PROFILES: Profile[] = [];

const TERMINAL_RUNTIME = 'terminal';
const COMMAND_KEPT = 'new-agent.command';
const KIND_KEPT = 'new-agent.kind';
const ADD_KIND = 'add';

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
  const kinds = startable(useStore(agentKinds, (state) => state));
  const [picked, setPicked] = useState(() => keptReading<string>(KIND_KEPT, true) ?? null);
  const kind = kinds.find((each) => each.id === picked) ?? (picked === TERMINAL ? null : (kinds[0] ?? null));
  const [command, setCommand] = useState(() => keptReading<string>(COMMAND_KEPT, true) ?? '');
  const words = commandFor(kind ? kind.command : command);
  const pickKind = (next: string) => (next === ADD_KIND ? showSettings('agents') : setPicked(next));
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
  const profiles = listed.value ?? NO_PROFILES;
  const looked = useRef<string | null>(null);
  useEffect(() => {
    if (!profiles.length || looked.current === machine) return;
    looked.current = machine;
    const settings = (each: string) => profiles.some((kept) => kept.directory === each);
    setFolder((now) =>
      settings(now) ? ((ui.get().folders[machine] ?? []).find((each) => !settings(each)) ?? '~') : now,
    );
  }, [machine, profiles]);
  const [starting, setStarting] = useState(false);

  const apartHere = apart && repository !== null;
  const ready = Boolean(folder.trim()) && !starting;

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
        runtime: TERMINAL_RUNTIME,
        machine,
        folder: tidyFolder(folder),
        worktree,
        command: words,
      })
      .then(
        (agent) => {
          keepReading(KIND_KEPT, kind ? kind.id : TERMINAL, true);
          if (!kind) keepReading(COMMAND_KEPT, command.trim(), true);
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
            placeholder="What should it do? Left empty, it only starts."
            aria-label="What should it do?"
            onChange={(event) => setFirstDraft(event.target.value)}
            onKeyDown={key}
          />
          <div className="tools">
            <div className="task-tools">
              <Picker
                label="The agent it starts"
                value={kind ? kind.id : TERMINAL}
                icon="terminal"
                options={[
                  ...kinds.map((each) => ({ id: each.id, name: kindName(each), note: each.command.trim() })),
                  { id: TERMINAL, name: 'Terminal', note: 'A command you type, or a shell' },
                  { id: ADD_KIND, name: 'Add an agent…', icon: 'plus' },
                ]}
                onPick={pickKind}
              />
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
        {kind && !apartHere ? null : (
          <div className="draft-more">
            {kind ? null : (
              <label className="kv-in">
                <span>Runs</span>
                <span className="field sm mono">
                  <input
                    type="text"
                    spellCheck={false}
                    value={command}
                    placeholder="A command, or empty for a shell"
                    aria-label="The command it runs in its terminal; left empty, it opens a shell"
                    onChange={(event) => setCommand(event.target.value)}
                  />
                </span>
              </label>
            )}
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
          </div>
        )}
      </div>
    </>
  );
}
