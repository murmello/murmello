import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, cx, Icon, IconButton, State, type Tone } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { accessWords, repositoryName } from '../model/repositories.ts';
import {
  type Author,
  blankEnvironment,
  cloneAddress,
  distinctSets,
  type EnvironmentDefinition,
  type EnvironmentImage,
  type EnvironmentView,
  type FoundSet,
  fromSet,
  type HostedMachine,
  type HostedMachineState,
  MOST_REPOSITORIES,
  type RunnerAbout,
  type Runners,
  type RunnerView,
  type RunnerWorld,
  readRunner,
  runnersStore,
  runnerWords,
  signable,
  withRepositories,
} from '../model/runners.ts';
import { useStore } from '../model/store.ts';
import { ui } from '../model/ui.ts';
import { useSource, useWorld } from '../world.tsx';
import { tidyFolder } from './FolderField.tsx';

const SURE = 4000;
const QUICK = 2000;
const SLOW = 10_000;
const NAMED = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
const MEMORIES = [1, 2, 4, 8] as const;
const IDLES = [5, 10, 30, 60, 240];

const images: { id: EnvironmentImage['kind']; name: string; blank: EnvironmentImage }[] = [
  { id: 'setup', name: 'Setup commands', blank: { kind: 'setup', commands: [] } },
  { id: 'dockerfile', name: 'Dockerfile', blank: { kind: 'dockerfile', dockerfile: '' } },
  { id: 'image', name: 'Image', blank: { kind: 'image', reference: '' } },
];

const machineWords: Record<HostedMachineState, { says: string; tone: Tone }> = {
  starting: { says: 'Starting', tone: 'working' },
  running: { says: 'Awake', tone: 'done' },
  suspending: { says: 'Falling asleep', tone: 'working' },
  asleep: { says: 'Asleep', tone: 'idle' },
  resuming: { says: 'Waking', tone: 'working' },
  ended: { says: 'Ended', tone: 'off' },
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const minutes = (count: number) => (count < 60 ? `${count} min` : plural(count / 60, 'hour'));
const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

type Ask = (method: string, path: string, body?: unknown) => Promise<unknown>;

function useSure(): [boolean, (act: () => void) => void] {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const back = window.setTimeout(() => setSure(false), SURE);
    return () => window.clearTimeout(back);
  }, [sure]);
  return [
    sure,
    (act) => {
      if (sure) act();
      setSure(!sure);
    },
  ];
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  mono,
  bad,
  secret,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  bad?: boolean;
  secret?: boolean;
}) {
  return (
    <div className={cx('field sm', mono && 'mono', bad && 'bad')}>
      <input
        type={secret ? 'password' : 'text'}
        autoComplete={secret ? 'new-password' : 'off'}
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function ImageFields({ image, change }: { image: EnvironmentImage; change: (image: EnvironmentImage) => void }) {
  const [text, setText] = useState(image.kind === 'setup' ? image.commands.join('\n') : '');
  if (image.kind === 'image')
    return (
      <Field
        label="Image"
        mono
        placeholder="registry/name:tag"
        value={image.reference}
        onChange={(reference) => change({ kind: 'image', reference })}
      />
    );
  const setup = image.kind === 'setup';
  return (
    <textarea
      className="ia-prompt mono"
      rows={4}
      spellCheck={false}
      aria-label={setup ? 'Setup commands, one to a line' : 'Dockerfile'}
      placeholder={
        setup ? 'apt-get update && apt-get install -y postgresql-client\nnpm install --global pnpm' : 'FROM …'
      }
      value={setup ? text : image.dockerfile}
      onChange={(event) => {
        const typed = event.target.value;
        setText(typed);
        change(setup ? { kind: 'setup', commands: lines(typed) } : { kind: 'dockerfile', dockerfile: typed });
      }}
    />
  );
}

const MOST_FOLDERS = 20;

function useSets(): FoundSet[] {
  const source = useSource();
  const folders = useStore(ui, (state) => state.folders);
  const places = useWorld(({ machines, agents }) =>
    machines
      .filter((each) => each.state === 'ready' && !each.guest)
      .flatMap(({ id }) => {
        const worked = agents.flatMap((each) => (each.machine === id ? [tidyFolder(each.folder)] : []));
        const known = new Set(['~/', ...(folders[id] ?? []).map(tidyFolder), ...worked]);
        return [...known].slice(0, MOST_FOLDERS).map((folder) => `${id}\n${folder}`);
      })
      .sort()
      .join('\0'),
  );
  const [sets, setSets] = useState<FoundSet[]>([]);
  useEffect(() => {
    let over = false;
    const looks = places
      .split('\0')
      .filter(Boolean)
      .map((place) => {
        const [machine = '', folder = ''] = place.split('\n');
        return source.repositories.sets(folder, machine).then(
          (found) => found.sets.map((set) => ({ ...set, machine })),
          () => [],
        );
      });
    void Promise.all(looks).then((found) => !over && setSets(distinctSets(found.flat())));
    return () => {
      over = true;
    };
  }, [source, places]);
  return sets;
}

function Repositories({
  definition,
  set,
}: {
  definition: EnvironmentDefinition;
  set: (patch: Partial<EnvironmentDefinition>) => void;
}) {
  const [typed, setTyped] = useState('');
  const [tried, setTried] = useState(false);
  const sets = useSets();
  const machines = useWorld((world) => world.machines);
  const { repositories } = definition;
  const given = typed.split(/[\s,]+/).filter(Boolean);
  const good = given.flatMap((each) => cloneAddress(each) ?? []);
  const bad = given.filter((each) => !cloneAddress(each));
  const put = (more: Parameters<typeof withRepositories>[1], without: string[]) => {
    const next = withRepositories(repositories, more);
    set({ repositories: next.repositories });
    const notes = [
      ...(without.length
        ? [`${without.join(', ')} ${without.length === 1 ? 'has' : 'have'} no address to copy from, so not added.`]
        : []),
      ...(next.over ? [`An environment holds ${MOST_REPOSITORIES} at most: ${next.over} left out.`] : []),
    ];
    if (notes.length) toast(notes.join(' '), 6000);
  };
  const add = () => {
    setTried(true);
    if (!good.length) return;
    put(
      good.map((origin) => ({ origin, access: 'rw' })),
      [],
    );
    setTyped(bad.join('\n'));
  };
  const use = (at: string) => {
    const set = sets[Number(at)];
    if (!set) return;
    const { found, without } = fromSet(set.repositories);
    put(found, without);
  };
  const whose = ({ shared, machine }: FoundSet) => {
    const named = machines.length > 1 ? machines.find((each) => each.id === machine)?.name : undefined;
    return shared ? 'The team’s' : named ? `Yours, on ${named}` : 'Yours';
  };
  const change = (at: number, patch: object) =>
    set({ repositories: repositories.map((one, index) => (index === at ? { ...one, ...patch } : one)) });
  return (
    <div className="env-repositories">
      {repositories.map((one, at) => (
        <div className="env-line" key={one.name}>
          <span className="grow said">
            <b>{one.name}</b>
            <small className="clip">{one.origin}</small>
          </span>
          <Field
            label={`Branch of ${one.name}`}
            mono
            placeholder="Its main branch"
            value={one.branch ?? ''}
            onChange={(branch) => change(at, { branch: branch.trim() || null })}
          />
          <Picker
            label={`What agents may do in ${one.name}`}
            value={one.access}
            options={[
              { id: 'rw', name: accessWords.rw },
              { id: 'ro', name: accessWords.ro },
            ]}
            onPick={(access) => change(at, { access })}
          />
          <IconButton
            icon="x"
            small
            label={`Take out ${one.name}`}
            onClick={() => set({ repositories: repositories.filter((_, index) => index !== at) })}
          />
        </div>
      ))}
      <form
        className="env-stack"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <textarea
          className="ia-prompt mono"
          rows={Math.min(8, Math.max(1, typed.split('\n').length))}
          spellCheck={false}
          aria-label="Repositories to add, one to a line"
          placeholder="https://github.com/team/repository"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setTried(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <div className="env-line">
          <small className={cx('grow', tried && bad.length > 0 && 'bad')}>
            {tried && bad.length
              ? `Not an address: ${bad.join(', ')}`
              : sets.length
                ? 'Paste several at once, one to a line, or add a set you keep.'
                : 'Paste several at once, one to a line.'}
          </small>
          {sets.length ? (
            <Picker
              label="Add a set"
              look="tool"
              icon="list"
              says="Add a set"
              value={null}
              options={sets.map((set, at) => ({
                id: String(at),
                name: set.name,
                note: `${whose(set)} · ${set.repositories
                  .map((each) => repositoryName(each.origin ?? each.folder ?? ''))
                  .join(', ')}`,
              }))}
              onPick={use}
            />
          ) : null}
          <Button kind="sec" small icon="plus" disabled={!given.length} onClick={add}>
            {good.length > 1 ? `Add ${good.length}` : 'Add'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Editor({
  given,
  fresh,
  about,
  secrets,
  save,
  close,
}: {
  given: EnvironmentDefinition;
  fresh: boolean;
  about: RunnerAbout;
  secrets: string[];
  save: (definition: EnvironmentDefinition) => Promise<void>;
  close: () => void;
}) {
  const [definition, setDefinition] = useState(given);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<EnvironmentDefinition>) => setDefinition((now) => ({ ...now, ...patch }));
  const { image, dotfiles } = definition;
  const named = NAMED.test(definition.name);
  const empty =
    (image.kind === 'image' && !image.reference.trim()) ||
    (image.kind === 'dockerfile' && !image.dockerfile.trim()) ||
    (dotfiles !== null && !dotfiles.install.trim());
  const hours = [...new Set([1, 4, 8, 24, 72, 168])].filter((one) => !about.longestHours || one <= about.longestHours);
  const names = [...new Set([...secrets, ...definition.secrets])].sort();
  const submit = () => {
    setBusy(true);
    setProblem(null);
    save(definition)
      .then(close, (error) => setProblem(runnerWords(error)))
      .finally(() => setBusy(false));
  };
  return (
    <section className="env-editor" aria-label={fresh ? 'New environment' : `Edit ${given.name}`}>
      <ul className="list rows form">
        {fresh ? (
          <li>
            <span className="k">Name</span>
            <Field
              label="Name"
              placeholder="web"
              value={definition.name}
              bad={definition.name !== '' && !named}
              onChange={(name) => set({ name })}
            />
            <small>Lowercase letters, digits and hyphens</small>
          </li>
        ) : null}
        <li className="env-tall">
          <span className="k">Made from</span>
          <div className="grow env-stack">
            <div className="seg" role="group" aria-label="Made from">
              {images.map((each) => (
                <button
                  type="button"
                  key={each.id}
                  className={cx(image.kind === each.id && 'on')}
                  aria-pressed={image.kind === each.id}
                  onClick={() => image.kind !== each.id && set({ image: each.blank })}
                >
                  {each.name}
                </button>
              ))}
            </div>
            <ImageFields key={image.kind} image={image} change={(next) => set({ image: next })} />
            <small>
              {image.kind === 'setup'
                ? 'Run one after another, as root, each time it is built. Never write a secret here.'
                : 'It has to build on Murmello’s engine image. Never write a secret here.'}
            </small>
          </div>
        </li>
        <li className="env-tall">
          <span className="k">Repositories</span>
          <Repositories definition={definition} set={set} />
        </li>
        <li className="env-tall">
          <span className="k">Dotfiles</span>
          <div className="grow env-stack">
            <div className="env-line">
              <Field
                label="Dotfiles repository"
                mono
                placeholder="https://github.com/you/dotfiles"
                value={dotfiles?.origin ?? ''}
                onChange={(origin) =>
                  set({
                    dotfiles: origin.trim()
                      ? { branch: null, install: 'install.sh', ...dotfiles, origin: origin.trim() }
                      : null,
                  })
                }
              />
              {dotfiles ? (
                <Field
                  label="Its install script"
                  mono
                  value={dotfiles.install}
                  onChange={(install) => set({ dotfiles: { ...dotfiles, install } })}
                />
              ) : null}
            </div>
            <small>Optional. Its install script runs while the environment is built.</small>
          </div>
        </li>
        <li className="env-tall">
          <span className="k">Secrets</span>
          <div className="grow env-stack">
            {names.length ? (
              <div className="checks">
                {names.map((name) => {
                  const on = definition.secrets.includes(name);
                  return (
                    <button
                      type="button"
                      key={name}
                      className={cx('chip pick mono', on && 'on')}
                      aria-pressed={on}
                      onClick={() =>
                        set({
                          secrets: on
                            ? definition.secrets.filter((one) => one !== name)
                            : [...definition.secrets, name],
                        })
                      }
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <small>
              {names.length
                ? 'Given to a machine when it starts, and never kept in the image.'
                : 'None yet. Add them under Secrets, then choose them here.'}
            </small>
          </div>
        </li>
        <li>
          <span className="k">Size</span>
          <span className="grow" />
          <Picker
            label="Memory"
            value={String(definition.memory)}
            options={MEMORIES.map((one) => ({ id: String(one), name: `${one} GB` }))}
            onPick={(memory) => set({ memory: Number(memory) as EnvironmentDefinition['memory'] })}
          />
        </li>
        <li>
          <span className="k">Sleeps</span>
          <span className="grow said">
            <small>When nothing has run and nobody has typed for this long. It wakes when someone comes back.</small>
          </span>
          <Picker
            label="Sleeps after"
            value={String(definition.idleMinutes)}
            options={[...new Set([...IDLES, definition.idleMinutes])]
              .sort((one, other) => one - other)
              .map((one) => ({ id: String(one), name: `After ${minutes(one)}` }))}
            onPick={(idle) => set({ idleMinutes: Number(idle) })}
          />
        </li>
        <li>
          <span className="k">Ends</span>
          <span className="grow said">
            <small>
              {about.longestHours
                ? `Machines here live ${about.longestHours} hours at most, asleep or awake. Their work is saved first.`
                : 'Its work is saved first.'}
            </small>
          </span>
          <Picker
            label="Ends after"
            value={String(definition.hours ?? about.longestHours ?? 'never')}
            options={[
              ...(about.longestHours ? [] : [{ id: 'never', name: 'Never' }]),
              ...[...new Set([...hours, ...(definition.hours ? [definition.hours] : [])])]
                .sort((one, other) => one - other)
                .map((one) => ({ id: String(one), name: `After ${plural(one, 'hour')}` })),
            ]}
            onPick={(one) => set({ hours: one === 'never' ? null : Number(one) })}
          />
        </li>
      </ul>
      {problem ? (
        <p className="machine-note bad" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="env-foot">
        <Button kind="quiet" small onClick={close}>
          Cancel
        </Button>
        <Button kind="pri" small disabled={busy || !named || empty} onClick={submit}>
          Save and build
        </Button>
      </div>
    </section>
  );
}

function Log({ ask, name, building }: { ask: Ask; name: string; building: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (text !== null && atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  useEffect(() => {
    let over = false;
    const read = () =>
      ask('GET', `environments/${name}/log`).then(
        (said) => !over && setText(String(said)),
        (error) => !over && setText(runnerWords(error)),
      );
    void read();
    const timer = building ? window.setInterval(read, QUICK) : undefined;
    return () => {
      over = true;
      window.clearInterval(timer);
    };
  }, [ask, name, building]);
  return (
    <pre
      className="env-log mono"
      role="log"
      aria-label={`Build log of ${name}`}
      ref={box}
      onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
        atEnd.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
    >
      {text === null ? 'Reading…' : text || 'Nothing yet.'}
    </pre>
  );
}

const described = ({ repositories, memory, idleMinutes, secrets }: EnvironmentDefinition) =>
  [
    repositories.length ? repositories.map((one) => one.name).join(', ') : 'No repositories',
    `${memory} GB`,
    `sleeps after ${minutes(idleMinutes)}`,
    ...(secrets.length ? [plural(secrets.length, 'secret')] : []),
  ].join(' · ');

function buildState({ build, image }: EnvironmentView): { says: string; tone: Tone } {
  if (build?.state === 'building') return { says: 'Building', tone: 'working' };
  if (build?.state === 'failed') return { says: 'Build failed', tone: 'failed' };
  if (!image) return { says: 'Not built', tone: 'off' };
  return image.current ? { says: 'Ready', tone: 'done' } : { says: 'Changed since its build', tone: 'you' };
}

function EnvironmentRow({
  view,
  ask,
  act,
  start,
  starting,
  edit,
}: {
  view: EnvironmentView;
  ask: Ask;
  act: (what: Promise<unknown>) => void;
  start: () => void;
  starting: boolean;
  edit: () => void;
}) {
  const [log, setLog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { definition, build, image, missing } = view;
  const { name } = definition;
  const building = build?.state === 'building';
  const { says, tone } = buildState(view);
  const pick = (what: string) => {
    if (what === 'edit') edit();
    if (what === 'build') act(ask('POST', `environments/${name}/build`));
    if (what === 'log') setLog(!log);
    if (what === 'remove') setDeleting(true);
  };
  return (
    <li className="env-row">
      <div className="env-line">
        <span className="grow said">
          <b>{name}</b>
          <small>{described(definition)}</small>
        </span>
        <State tone={tone}>{says}</State>
        <Button kind="sec" small disabled={!image || missing.length > 0 || starting} onClick={start}>
          {starting ? 'Starting' : 'Start a machine'}
        </Button>
        <Picker
          label={`More about ${name}`}
          look="icon"
          icon="more"
          value={null}
          onPick={pick}
          options={[
            { id: 'edit', name: 'Edit', icon: 'edit' },
            ...(building ? [] : [{ id: 'build', name: 'Build again', icon: 'reload' }]),
            ...(build
              ? [{ id: 'log', name: log ? 'Hide the build log' : 'Show the build log', icon: 'terminal' }]
              : []),
            { id: 'remove', name: 'Delete', icon: 'x', danger: true },
          ]}
        />
      </div>
      {missing.length ? (
        <small className="bad">
          {missing.join(', ')} {missing.length === 1 ? 'has' : 'have'} no value yet. Set it under Secrets.
        </small>
      ) : null}
      {build?.state === 'failed' && !log ? (
        <div className="env-line">
          <span className="grow said">
            <small className="bad">{build.why ?? 'It stopped before it was done.'}</small>
            {image ? <small>Machines still start from the build before this one.</small> : null}
          </span>
          <Button kind="quiet" small onClick={() => setLog(true)}>
            Show the log
          </Button>
        </div>
      ) : null}
      {deleting ? (
        <div className="env-line">
          <small className="grow">Delete {name} and its image?</small>
          <Button kind="quiet" small onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button
            kind="sec"
            small
            className="danger"
            onClick={() => {
              setDeleting(false);
              act(ask('DELETE', `environments/${name}`));
            }}
          >
            Delete
          </Button>
        </div>
      ) : null}
      {log ? <Log ask={ask} name={name} building={building} /> : null}
    </li>
  );
}

function Secrets({
  names,
  ask,
  act,
}: {
  names: string[];
  ask: Ask;
  act: (what: Promise<unknown>) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const save = () =>
    void act(ask('PUT', `secrets/${encodeURIComponent(name.trim())}`, { value })).then((done) => {
      setValue('');
      if (done) setName('');
    });
  return (
    <ul className="list rows form">
      {names.map((one) => (
        <li key={one}>
          <span className="grow mono clip">{one}</span>
          <Button kind="quiet" small onClick={() => setName(one)}>
            Replace
          </Button>
          <IconButton
            icon="x"
            small
            label={`Delete ${one}`}
            onClick={() => void act(ask('DELETE', `secrets/${encodeURIComponent(one)}`))}
          />
        </li>
      ))}
      <li>
        <form
          className="env-line grow"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim() && value) save();
          }}
        >
          <Field label="Name of the secret" mono placeholder="API_KEY" value={name} onChange={setName} />
          <Field label="Its value" secret placeholder="Value" value={value} onChange={setValue} />
          <Button kind="sec" small disabled={!name.trim() || !value} onClick={save}>
            {names.includes(name.trim()) ? 'Replace' : 'Add'}
          </Button>
        </form>
      </li>
    </ul>
  );
}

const endsWords: Record<string, string> = {
  hours_over: 'Its time was over. Its work is saved.',
  lost: 'It was lost.',
  removed: 'Removed.',
};

function MachineRow({
  machine,
  reached,
  ask,
  act,
}: {
  machine: HostedMachine;
  reached: boolean;
  ask: Ask;
  act: (what: Promise<unknown>) => void;
}) {
  const [sure, surely] = useSure();
  const { key, state } = machine;
  const { says, tone } = machineWords[state];
  const waiting = machine.waiting?.length ?? 0;
  const ended = state === 'ended';
  const may = reached && machine.access !== 'view';
  const notes = [
    machine.environment,
    ...(waiting && !ended ? [`${plural(waiting, 'answer')} needed`] : []),
    ...(ended && machine.why ? [endsWords[machine.why] ?? machine.why] : []),
    ...(!ended && machine.endsSoon && machine.ends
      ? [
          `ends at ${new Date(machine.ends * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
        ]
      : []),
    ...(reached ? [] : ['someone else’s']),
  ];
  return (
    <li>
      <span className="grow said">
        <b>{machine.name ?? key}</b>
        <small>{notes.join(' · ')}</small>
      </span>
      <State tone={tone}>{says}</State>
      {may && state === 'running' ? (
        <Button kind="sec" small onClick={() => act(ask('POST', `machines/${key}/suspend`))}>
          Put to sleep
        </Button>
      ) : null}
      {may && state === 'asleep' ? (
        <Button kind="sec" small onClick={() => act(ask('POST', `machines/${key}/resume`))}>
          Wake
        </Button>
      ) : null}
      <Button
        kind="quiet"
        small
        className={cx(sure && 'danger')}
        onClick={() => surely(() => act(ask('DELETE', `machines/${key}`)))}
      >
        {sure ? (ended ? 'Forget its saved work?' : 'End it?') : ended ? 'Forget' : 'End'}
      </Button>
    </li>
  );
}

function Commits({ author, keep }: { author: Author; keep: (author: Author) => void }) {
  const [draft, setDraft] = useState<Author | null>(null);
  if (!draft)
    return (
      <div className="env-line env-commits">
        <p className="lede grow">
          {signable(author) ? (
            <>
              Commits in the machines you start are by{' '}
              <b>
                {author.name} &lt;{author.email}&gt;
              </b>
              , unless the environment sets its own. Anyone who sees a commit sees this.
            </>
          ) : (
            'A machine you start can’t commit until you say the name and email to commit with, or the environment sets them.'
          )}
        </p>
        <Button kind="quiet" small onClick={() => setDraft(author)}>
          {signable(author) ? 'Change' : 'Set'}
        </Button>
      </div>
    );
  const save = () => {
    if (!signable(draft)) return;
    keep({ name: draft.name.trim(), email: draft.email.trim() });
    setDraft(null);
  };
  return (
    <form
      className="env-line env-commits"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field
        label="Name to commit with"
        placeholder="Name"
        value={draft.name}
        onChange={(name) => setDraft({ ...draft, name })}
      />
      <Field
        label="Email to commit with"
        placeholder="Email"
        value={draft.email}
        onChange={(email) => setDraft({ ...draft, email })}
      />
      <Button kind="quiet" small onClick={() => setDraft(null)}>
        Cancel
      </Button>
      <Button kind="sec" small disabled={!signable(draft)} onClick={save}>
        Save
      </Button>
      <button type="submit" hidden />
    </form>
  );
}

const machineNameFor = (environment: string, taken: (string | undefined)[]) => {
  for (let at = 1; ; at += 1) if (!taken.includes(`${environment}-${at}`)) return `${environment}-${at}`;
};

function RunnerPage({ runners, runner }: { runners: Runners; runner: RunnerView }) {
  const { value, problem, again } = useKept<RunnerWorld>(`runner:${runner.id}`, () => readRunner(runners, runner.id));
  const [editing, setEditing] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [author, setAuthor] = useState(() => runners.author.get());
  const ask = useCallback<Ask>(
    (method, path, body) => runners.ask(runner.id, method, path, body),
    [runners, runner.id],
  );
  const moving =
    value?.environments.some((one) => one.build?.state === 'building') ||
    value?.machines.some((one) => ['starting', 'suspending', 'resuming'].includes(one.state));
  useEffect(() => {
    const timer = window.setInterval(() => void again(), moving ? QUICK : SLOW);
    return () => window.clearInterval(timer);
  }, [again, moving]);
  const act = (what: Promise<unknown>) =>
    what
      .then(
        () => true,
        (error) => {
          toast(runnerWords(error));
          return false;
        },
      )
      .finally(again);
  if (!value)
    return <p className="lede">{problem ? `${runner.name} can’t be reached, or doesn’t let you in.` : 'Reading…'}</p>;
  const { about, environments, secrets, machines, others } = value;
  const save = async (definition: EnvironmentDefinition) => {
    await ask('PUT', `environments/${definition.name}`, definition);
    await ask('POST', `environments/${definition.name}/build`);
    await again();
  };
  const start = (environment: string) => {
    setStarting(environment);
    const name = machineNameFor(
      environment,
      machines.map((one) => one.name),
    );
    void act(runners.start(runner.id, environment, name, signable(author) ? author : null)).finally(() =>
      setStarting(null),
    );
  };
  const all = [
    ...machines.map((machine) => ({ machine, reached: true })),
    ...others.map((machine) => ({ machine, reached: false })),
  ];
  return (
    <>
      <p className="env-who">
        <Icon name="lock" size="sm" />
        <span>
          Whoever runs the computer “{runner.name}” is on can read every secret here, the work it saves, and what waits
          for an answer while a machine sleeps. The Murmello server can’t.
        </span>
      </p>
      <h6>Environments</h6>
      {environments.length === 0 && editing === null ? (
        <p className="lede">
          An environment is a machine described once: what is installed and which repositories it has. Each machine you
          start from it is fresh, and sleeps when nobody needs it.
        </p>
      ) : null}
      <ul className="list rows">
        {environments.map((view) => {
          const { name } = view.definition;
          return editing === name ? (
            <li key={name} className="env-row">
              <b>{name}</b>
              <Editor
                given={view.definition}
                fresh={false}
                about={about}
                secrets={secrets}
                save={save}
                close={() => setEditing(null)}
              />
            </li>
          ) : (
            <EnvironmentRow
              key={name}
              view={view}
              ask={ask}
              act={(what) => void act(what)}
              start={() => start(name)}
              starting={starting === name}
              edit={() => setEditing(name)}
            />
          );
        })}
      </ul>
      {environments.length ? (
        <Commits
          author={author}
          keep={(next) => {
            runners.author.keep(next);
            setAuthor(next);
          }}
        />
      ) : null}
      {editing === '' ? (
        <Editor
          given={blankEnvironment(about.longestHours)}
          fresh
          about={about}
          secrets={secrets}
          save={save}
          close={() => setEditing(null)}
        />
      ) : (
        <div className="env-add">
          <Button kind="sec" small icon="plus" onClick={() => setEditing('')}>
            New environment
          </Button>
        </div>
      )}
      <h6>Secrets</h6>
      <Secrets names={secrets} ask={ask} act={act} />
      <h6>Machines</h6>
      <p className="lede">
        {about.limits.machines} can be awake at once, for {about.limits.hoursPerDay} hours a day between them.
      </p>
      <ul className="list rows">
        {all.length === 0 ? <li className="quiet">None yet.</li> : null}
        {all.map(({ machine, reached }) => (
          <MachineRow key={machine.key} machine={machine} reached={reached} ask={ask} act={(what) => void act(what)} />
        ))}
      </ul>
    </>
  );
}

export function EnvironmentsSettings() {
  const runners = useStore(runnersStore, (state) => state.runners);
  return runners ? <Chosen runners={runners} /> : null;
}

function Chosen({ runners }: { runners: Runners }) {
  const { value: list, again } = useKept<RunnerView[]>('runners', () => runners.list());
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { AddRunner } = runners;
  const runner = list?.find((one) => one.id === chosen) ?? list?.find((one) => one.online) ?? list?.[0];
  return (
    <div className="environments">
      {list && !list.length ? (
        <p className="lede">
          A runner builds environments and starts machines in them, on a computer you choose or in your AWS account. Add
          one to begin.
        </p>
      ) : null}
      {list?.length ? (
        <div className="env-line env-runner">
          <span className="k">Runner</span>
          <Picker
            label="Runner"
            value={runner?.id ?? null}
            options={list.map((one) => ({
              id: one.id,
              name: one.name,
              ...(one.online ? {} : { note: 'Not connected' }),
            }))}
            onPick={setChosen}
          />
          <span className="grow" />
          <Button kind="quiet" small icon="plus" onClick={() => setAdding(true)}>
            Add a runner
          </Button>
        </div>
      ) : null}
      {list && (adding || !list.length) ? (
        <AddRunner
          done={() => {
            setAdding(false);
            void again();
          }}
        />
      ) : null}
      {runner ? (
        runner.online ? (
          <RunnerPage key={runner.id} runners={runners} runner={runner} />
        ) : (
          <div className="env-line">
            <p className="lede grow">{runner.name} isn’t connected. Start it again on its computer.</p>
            <Button kind="sec" small onClick={() => void again()}>
              Look again
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}
