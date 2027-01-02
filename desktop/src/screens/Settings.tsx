import { type ReactNode, useEffect, useRef } from 'react';
import type { Appearance } from '../../shell/bridge.ts';
import { Button, cx, Icon, Switch } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { Picker } from '../lib/Picker.tsx';
import { usesCommandKey } from '../lib/shell.ts';
import {
  bestVoice,
  canSpeak,
  chooseVoice,
  chosenVoice,
  SAMPLE,
  speak,
  stopSpeaking,
  useSpeaking,
  useVoices,
  type Voice,
} from '../lib/speak.ts';
import { agoWords } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { webPage } from '../lib/web.ts';
import { useOffersComputer } from '../model/computer-access.ts';
import { runnersStore } from '../model/runners.ts';
import { createStore, useStore } from '../model/store.ts';
import { FONT, SCROLLBACKS, setTerminal, terminalSettings } from '../model/terminal-settings.ts';
import type { Runtime } from '../model/types.ts';
import { openSettings, rememberStart, setTheme, ui } from '../model/ui.ts';
import { finishes, isFinish, isMethod, methods } from '../model/worktree.ts';
import { useSource, useWorld } from '../world.tsx';
import { ConnectionsSettings } from './Connections.tsx';
import { EnvironmentsSettings } from './Environments.tsx';
import { Hooks } from './SettingsAccess.tsx';
import { AgentKinds } from './SettingsAgents.tsx';
import { CloudSettings } from './SettingsCloud.tsx';
import { ComputerSettings } from './SettingsComputer.tsx';
import { DailyCount } from './SettingsCounts.tsx';
import { IssueActions } from './SettingsIssues.tsx';

const themes: { id: Appearance; name: string }[] = [
  { id: 'system', name: 'System' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
];

const groups = [
  { name: 'App', tabs: ['account', 'general', 'terminal', 'shortcuts', 'experimental'] },
  { name: 'Agents', tabs: ['agents', 'worktrees', 'hooks'] },
  { name: 'Cloud', tabs: ['cloud', 'environments', 'integrations'] },
  { name: 'Services', tabs: ['connections', 'issues'] },
] as const;
type Tab = (typeof groups)[number]['tabs'][number];
const TAB_NAMES: Record<Tab, string> = {
  account: 'Account',
  general: 'General',
  agents: 'Coding agents',
  cloud: 'This computer',
  environments: 'Environments',
  integrations: 'Integrations',
  connections: 'Connections',
  issues: 'Issues',
  worktrees: 'Worktrees',
  terminal: 'Terminal',
  hooks: 'Hooks',
  shortcuts: 'Shortcuts',
  experimental: 'Experimental',
};

function Updates({ runtime }: { runtime: Runtime }) {
  const source = useSource();
  const update = runtime.update;
  if (!update) return null;
  const line = update.checking
    ? 'Looking for a newer release…'
    : update.held
      ? `Version ${update.held.version} is held back: ${update.held.reason} Version ${runtime.installed ?? ''} stays in use.`
      : update.problem
        ? `The last look learned nothing: ${update.problem}`
        : update.checkedAt
          ? `Murmello keeps its own copy of ${runtime.name}. Last looked ${agoWords(update.checkedAt, Date.now()).toLowerCase()}.`
          : `Murmello keeps its own copy of ${runtime.name}, and takes a newer release once it passes a check.`;
  return (
    <li>
      <span className="k">Updates</span>
      <Said title="Update automatically" detail={line} />
      <Button
        kind="sec"
        small
        disabled={update.checking}
        onClick={() => void source.checkRuntimeUpdate(runtime.type).catch((error: Error) => toast(error.message))}
      >
        {update.checking ? 'Checking' : 'Check now'}
      </Button>
      <Switch
        label={`Update ${runtime.name} automatically`}
        on={update.auto}
        onChange={(auto) =>
          void source.setRuntimeUpdate(runtime.type, auto).catch((error: Error) => toast(error.message))
        }
      />
    </li>
  );
}

function Said({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return (
    <span className="grow said">
      <b>{title}</b>
      {detail ? <small>{detail}</small> : null}
    </span>
  );
}

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([navigator.language], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

const voiceNote = (voice: Voice) =>
  `${languageName(voice.language)}${voice.quality === 2 ? ' · Premium' : voice.quality === 1 ? ' · Enhanced' : ''}`;

const SAMPLE_ID = 'settings:voice';

function ReadAloud() {
  const voices = useVoices();
  const chosen = useStore(chosenVoice, (id) => id);
  const listening = useSpeaking(SAMPLE_ID);
  if (!canSpeak()) return null;
  const picked = voices.find((each) => each.id === chosen);
  const best = bestVoice(voices);
  const natural = voices.some((each) => each.quality > 0);
  return (
    <li>
      <span className="k">Read aloud</span>
      <Said
        title="Voice"
        detail={
          natural
            ? 'The voice a reply is read aloud in.'
            : usesCommandKey()
              ? 'Only the system’s plain voices are installed. Natural ones are downloaded in System Settings, under Accessibility, Spoken Content, System voice, Manage Voices.'
              : 'Only the system’s plain voices are installed. Natural ones are added in the system’s own settings.'
        }
      />
      <Picker
        label="Read-aloud voice"
        value={picked ? picked.id : 'auto'}
        options={[
          { id: 'auto', name: 'Best available', note: best ? `Now ${best.name}` : 'The system’s own voice' },
          ...voices.map((each) => ({ id: each.id, name: each.name, note: voiceNote(each) })),
        ]}
        {...(voices.length > 8 ? { search: 'Find a voice' } : {})}
        onPick={(id) => chooseVoice(id === 'auto' ? null : id)}
      />
      <Button
        kind="quiet"
        small
        icon={listening ? 'stop' : 'speak'}
        onClick={() => (listening ? stopSpeaking(SAMPLE_ID) : speak(SAMPLE_ID, SAMPLE))}
      >
        {listening ? 'Stop' : 'Listen'}
      </Button>
    </li>
  );
}

function General() {
  const theme = useStore(ui, (state) => state.theme);
  const runtimes = useWorld((world) => world.runtimes);
  const engine = useWorld((world) => world.engine);
  return (
    <ul className="list rows form">
      <li>
        <span className="k">Appearance</span>
        <div className="seg" role="group" aria-label="Appearance">
          {themes.map((each) => (
            <button
              type="button"
              className={cx(theme === each.id && 'on')}
              aria-pressed={theme === each.id}
              key={each.id}
              onClick={() => setTheme(each.id)}
            >
              {each.name}
            </button>
          ))}
        </div>
      </li>
      <ReadAloud />
      {runtimes.map((runtime) => (
        <li key={runtime.type}>
          <span className="k">Coding agent</span>
          <Said
            title={runtime.name}
            detail={
              !runtime.installed
                ? 'Not installed on this machine.'
                : runtime.usable
                  ? `Version ${runtime.installed}.`
                  : `Version ${runtime.installed} is older than Murmello can drive. Update it.`
            }
          />
        </li>
      ))}
      {runtimes.map((runtime) =>
        runtime.update ? <Updates key={`${runtime.type}-update`} runtime={runtime} /> : null,
      )}
      <li>
        <span className="k">Engine</span>
        <Said
          title={engine.reached ? `Running${engine.version ? `, version ${engine.version}` : ''}` : 'Not running'}
          detail={
            engine.reached
              ? 'It runs your agents on this machine, and keeps them running while this window is closed.'
              : (engine.problem ?? undefined)
          }
        />
      </li>
      <DailyCount />
      <li>
        <span className="k">Build</span>
        <span className="grow clip quiet">
          <span className="mono">{__BUILD__.commit}</span>, made{' '}
          {new Date(__BUILD__.at).toLocaleString(undefined, {
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </span>
      </li>
    </ul>
  );
}

function Worktrees() {
  const started = useStore(ui, (state) => state.started);
  const set = (patch: Partial<typeof started>) => rememberStart({ ...started, ...patch });
  return (
    <>
      <h6>New agents in a repository</h6>
      <ul className="list rows form">
        <li>
          <span className="k">Work in</span>
          <Said
            title={started.apart ? 'Its own worktree' : 'The folder itself'}
            detail={
              started.apart
                ? 'A copy on a branch of its own, so your folder stays as it is until you land it.'
                : 'It edits your folder directly, on the branch checked out there.'
            }
          />
          <Picker
            label="Work in"
            value={started.apart ? 'apart' : 'folder'}
            options={[
              { id: 'apart', name: 'Its own worktree' },
              { id: 'folder', name: 'The folder itself' },
            ]}
            onPick={(pick) => set({ apart: pick === 'apart' })}
          />
        </li>
        <li>
          <span className="k">When it finishes</span>
          <Said
            title={finishes.find((each) => each.id === started.finish)?.name}
            detail={finishes.find((each) => each.id === started.finish)?.note}
          />
          <Picker
            label="When it finishes"
            value={started.finish}
            options={finishes.map((each) => ({ id: each.id, name: each.name }))}
            onPick={(pick) => isFinish(pick) && set({ finish: pick })}
          />
        </li>
        <li>
          <span className="k">Landing</span>
          <Said
            title={methods.find((each) => each.id === started.method)?.name}
            detail={methods.find((each) => each.id === started.method)?.note}
          />
          <Picker
            label="Landing"
            value={started.method}
            options={methods.map((each) => ({ id: each.id, name: each.name }))}
            onPick={(pick) => isMethod(pick) && set({ method: pick })}
          />
        </li>
      </ul>
      <h6>In each worktree</h6>
      <ul className="list rows form">
        <li>
          <span className="k">Where they are</span>
          <Said
            title="Each agent’s in a folder of its own in Murmello’s data"
            detail="Deleting its agent removes it; its branch stays, with its commits."
          />
        </li>
      </ul>
    </>
  );
}

function Terminal() {
  const settings = useStore(terminalSettings, (state) => state);
  return (
    <ul className="list rows form">
      <li>
        <span className="k">Font size</span>
        <span className="grow" />
        <div className="stepper" role="group" aria-label="Terminal font size">
          <button
            type="button"
            aria-label="Smaller"
            disabled={settings.fontSize <= FONT.least}
            onClick={() => setTerminal({ fontSize: settings.fontSize - 1 })}
          >
            <Icon name="minus" size="sm" />
          </button>
          <span className="mono">{settings.fontSize} pt</span>
          <button
            type="button"
            aria-label="Larger"
            disabled={settings.fontSize >= FONT.most}
            onClick={() => setTerminal({ fontSize: settings.fontSize + 1 })}
          >
            <Icon name="plus" size="sm" />
          </button>
        </div>
      </li>
      <li>
        <span className="k">Cursor</span>
        <Said title="Blinking cursor" />
        <Switch label="Blinking cursor" on={settings.cursorBlink} onChange={(on) => setTerminal({ cursorBlink: on })} />
      </li>
      <li>
        <span className="k">Input</span>
        <Said title="Option as Alt" detail="Send Option key combinations to the terminal." />
        <Switch label="Option as Alt" on={settings.optionAsAlt} onChange={(on) => setTerminal({ optionAsAlt: on })} />
      </li>
      <li>
        <span className="k">Scrollback</span>
        <Said title="History kept in each terminal" />
        <div className="seg" role="group" aria-label="Scrollback">
          {SCROLLBACKS.map((size) => (
            <button
              type="button"
              className={cx(settings.scrollbackMB === size && 'on')}
              aria-pressed={settings.scrollbackMB === size}
              key={size}
              onClick={() => setTerminal({ scrollbackMB: size })}
            >
              {size} MB
            </button>
          ))}
        </div>
      </li>
    </ul>
  );
}

function Shortcuts() {
  const { offered } = useOffersComputer(null);
  const command = usesCommandKey();
  const shifted = (key: string) => (command ? `⇧⌘${key}` : `Ctrl Shift ${key}`);
  const keys: [string, string][] = [
    ['Search or run a command', shortcut('K')],
    ['New agent', shortcut('N')],
    ['Settings', shortcut(',')],
    ['Needs you', shifted('Y')],
    ['Agent profiles', shifted('L')],
    ['Machines', shifted('M')],
    ['Back / forward', `${shortcut('[')} / ${shortcut(']')}`],
    ['Back / forward on the trackpad', 'Swipe with two fingers'],
    ['Sidebar', shortcut('B')],
    ['Utility panel', shortcut('J')],
    ['The utility panel alone', shifted(command ? '↩' : 'Enter')],
    ['Agents side by side', shortcut('\\')],
    ['A tab of the utility panel', `${shortcut('1')}–9`],
    ['Next / previous tab', command ? '⌃Tab / ⌃⇧Tab' : 'Ctrl Tab / Ctrl Shift Tab'],
    ['New shell', shortcut('T')],
    ['Split the shell beside / under', `${shortcut('D')} / ${shifted('D')}`],
    ['Changes / web page', `${shifted('G')} / ${shifted('B')}`],
    ...(offered ? [['Computer use', shifted('U')] as [string, string]] : []),
    ['Workspace agent', shifted('K')],
    ['Search the files', shifted('F')],
    ['Close the tab in front, or the window', shortcut('W')],
    ['Minimize', command ? '⌘M' : 'Ctrl M'],
    ['Full screen', command ? '⌃⌘F' : 'F11'],
    ['Copy / paste / select all', `${shortcut('C')} / ${shortcut('V')} / ${shortcut('A')}`],
  ];
  return (
    <ul className="list rows form keys-list">
      {keys.map(([name, keys]) => (
        <li key={name}>
          <span className="grow">{name}</span>
          <kbd>{keys}</kbd>
        </li>
      ))}
    </ul>
  );
}

const SHELL_ONLY: readonly Tab[] = ['cloud', 'connections', 'issues', 'hooks', 'experimental'];
const offered = (tab: Tab) => {
  if (tab === 'environments') return runnersStore.get().runners !== null;
  if (tab === 'integrations') return webPage()?.Integrations !== undefined;
  return webPage() ? !SHELL_ONLY.includes(tab) : tab !== 'account';
};

const settingsTab = createStore<Tab>('general');

export function showSettings(tab: Tab): void {
  settingsTab.set(tab);
  openSettings();
}

function SettingsList({ tab }: { tab: Tab }) {
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.querySelector(`#settings-${tab}`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);
  return (
    <div className="settings-tabs" role="tablist" aria-label="Settings" ref={tabs}>
      {groups.map((group) => {
        const shown = group.tabs.filter(offered);
        return shown.length ? (
          <div className="settings-group" role="presentation" key={group.name}>
            <h6 role="presentation">{group.name}</h6>
            {shown.map((each) => (
              <button
                type="button"
                role="tab"
                id={`settings-${each}`}
                aria-selected={tab === each}
                aria-controls="settings-page"
                className={cx('row', tab === each && 'on')}
                key={each}
                onClick={() => settingsTab.set(each)}
              >
                <span>{TAB_NAMES[each]}</span>
              </button>
            ))}
          </div>
        ) : null;
      })}
    </div>
  );
}

export function Settings() {
  const Account = webPage()?.Account;
  const Integrations = webPage()?.Integrations;
  const tab = useStore(settingsTab, (state) => state);
  return (
    <div className="isles">
      <section className="isle machines settings" aria-label="Settings">
        <header className="ih under-corner">
          <h2>Settings</h2>
        </header>
        <div className="settings-in">
          <SettingsList tab={tab} />
          <div className="cbody">
            <div id="settings-page" role="tabpanel" aria-labelledby={`settings-${tab}`}>
              {tab === 'account' && Account ? <Account /> : null}
              {tab === 'general' ? <General /> : null}
              {tab === 'agents' ? <AgentKinds /> : null}
              {tab === 'cloud' ? <CloudSettings /> : null}
              {tab === 'environments' ? <EnvironmentsSettings /> : null}
              {tab === 'integrations' && Integrations ? <Integrations /> : null}
              {tab === 'connections' ? <ConnectionsSettings /> : null}
              {tab === 'issues' ? <IssueActions /> : null}
              {tab === 'worktrees' ? <Worktrees /> : null}
              {tab === 'terminal' ? <Terminal /> : null}
              {tab === 'hooks' ? <Hooks /> : null}
              {tab === 'shortcuts' ? <Shortcuts /> : null}
              {tab === 'experimental' ? <ComputerSettings /> : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
