import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { cx, Face, Icon, statusWords } from '../kit.tsx';
import { shortcut } from '../lib/keys.ts';
import { ranked } from '../lib/rank.ts';
import { useStore } from '../model/store.ts';
import type { World } from '../model/types.ts';
import {
  closeSheet,
  go,
  goBack,
  goForward,
  moveTab,
  openAddMachine,
  openNewAgent,
  openSettings,
  panelShown,
  setTheme,
  sidebarHidden,
  tabsOf,
  toggleInfo,
  toggleSidebar,
  toggleUtility,
  type UI,
  ui,
  viewOf,
} from '../model/ui.ts';
import { lookOf } from '../utility/UtilityIsland.tsx';
import { useWorld } from '../world.tsx';
import { Sheet } from './Sheet.tsx';

export interface Found {
  id: string;
  group: 'Agents' | 'Go to' | 'Commands';
  name: string;
  /** A few quiet words after the name. */
  hint: string | null;
  lead: ReactNode;
  keys: string | null;
  run: () => void;
}

/** Everything that can be found: every agent, every screen, and the commands that make sense right now. */
export function everything(world: World, view: UI): Found[] {
  const glyph = (name: string) => <Icon name={name} />;
  const route = view.route;
  const here = route.screen === 'agent' ? world.agents.find((agent) => agent.id === route.agent) : undefined;
  // What dragging a tab does, for the keyboard: the tab being shown out to an island of its own, or back.
  const tabs = here ? viewOf(view, here.id) : null;
  const islands = tabs ? tabsOf(tabs) : null;

  const agents: Found[] = world.agents.map((agent) => ({
    id: `agent:${agent.id}`,
    group: 'Agents',
    name: agent.name,
    hint: statusWords[agent.status],
    lead: <Face tint={agent.face} status={agent.status} agent={agent.id} />,
    keys: null,
    run: () => go({ screen: 'agent', agent: agent.id }),
  }));
  const place = (id: string, name: string, icon: string, run: () => void): Found => ({
    id,
    group: 'Go to',
    name,
    hint: null,
    lead: glyph(icon),
    keys: null,
    run,
  });
  const command = (id: string, name: string, icon: string, keys: string | null, run: () => void): Found => ({
    id,
    group: 'Commands',
    name,
    hint: null,
    lead: glyph(icon),
    keys,
    run,
  });

  return [
    ...agents,
    place('go:needs-you', 'Needs you', 'inbox', () => go({ screen: 'needs-you' })),
    place('go:profiles', 'Agent profiles', 'profiles', () => go({ screen: 'profiles' })),
    place('go:machines', 'Machines', 'machines', () => go({ screen: 'machines' })),
    command('do:new-agent', 'New agent', 'new', shortcut('N'), () => openNewAgent()),
    command('do:add-machine', 'Add a machine', 'machines', null, openAddMachine),
    ...(view.past.length ? [command('do:back', 'Back', 'left', shortcut('['), goBack)] : []),
    ...(view.ahead.length ? [command('do:forward', 'Forward', 'right', shortcut(']'), goForward)] : []),
    command(
      'do:sidebar',
      sidebarHidden(view) ? 'Show the sidebar' : 'Hide the sidebar',
      'sidebar',
      shortcut('B'),
      toggleSidebar,
    ),
    ...(here
      ? [
          command(
            'do:utility',
            panelShown(view, here.id) ? 'Hide the utility panel' : 'Show the utility panel',
            'panel',
            shortcut('J'),
            () => toggleUtility(here.id),
          ),
          command('do:info', `Info about ${here.name}`, 'info', shortcut('I'), () => toggleInfo(here.id)),
          ...(tabs && islands && islands.upper.length > 1
            ? [
                command('do:tab-out', `Open ${lookOf(tabs.tab).name} in an island of its own`, 'split', null, () =>
                  moveTab(here.id, tabs.tab, 'lower'),
                ),
              ]
            : []),
          ...(tabs?.lowerTab
            ? [
                command(
                  'do:tab-back',
                  `Put ${lookOf(tabs.lowerTab).name} back with the other tabs`,
                  'panel',
                  null,
                  () => moveTab(here.id, tabs.lowerTab ?? tabs.tab, 'upper'),
                ),
              ]
            : []),
        ]
      : []),
    command('do:settings', 'Settings', 'gear', shortcut(','), openSettings),
    command('do:light', 'Appearance: light', 'gear', null, () => setTheme('light')),
    command('do:dark', 'Appearance: dark', 'gear', null, () => setTheme('dark')),
    command('do:system', 'Appearance: match the system', 'gear', null, () => setTheme('system')),
  ];
}

function FindBox() {
  const world = useWorld((state) => state);
  const [typed, setTyped] = useState('');
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // What can be found is fixed when search opens: running a command must not reorder the list under the pointer.
  const [all] = useState(() => everything(world, ui.get()));
  const found = ranked(typed, all, (item) => item.name);
  const chosen = found[Math.min(at, found.length - 1)];

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls the item picked into view each time the pick moves
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);

  const run = (item: Found | undefined) => {
    if (!item) return;
    // Search closes first, so a command that opens a sheet of its own is not closed with it.
    closeSheet();
    item.run();
  };

  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setAt((now) => (Math.min(now, found.length - 1) + step + found.length) % Math.max(1, found.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(chosen);
    }
  };

  return (
    <>
      <div className="find-top">
        <Icon name="search" />
        <input
          type="text"
          // biome-ignore lint/a11y/noAutofocus: a sheet or search opened on purpose: the keyboard goes where its typing goes
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="find-results"
          aria-activedescendant={chosen ? `find-${chosen.id}` : undefined}
          aria-label="Search or run a command"
          placeholder="Search or run a command"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setAt(0);
          }}
          onKeyDown={key}
        />
        <kbd>esc</kbd>
      </div>
      <div className="find-list" id="find-results" role="listbox" aria-label="Results" ref={list}>
        {found.map((item, index) => (
          <div role="presentation" key={item.id}>
            {/* While nothing is typed the list keeps its groups, each under its name; a search is one ranked list. */}
            {!typed.trim() && item.group !== found[index - 1]?.group ? <h3>{item.group}</h3> : null}
            <button
              type="button"
              className={cx('mi', item === chosen && 'on')}
              id={`find-${item.id}`}
              role="option"
              aria-selected={item === chosen}
              tabIndex={-1}
              onPointerMove={() => setAt(index)}
              onClick={() => run(item)}
            >
              {item.lead}
              <b className="clip">{item.name}</b>
              {item.hint ? <small className="clip">{item.hint}</small> : null}
              <span className="grow" />
              {typed.trim() ? <small>{item.group}</small> : null}
              {item.keys ? <kbd>{item.keys}</kbd> : null}
            </button>
          </div>
        ))}
        {found.length ? null : <p className="none">Nothing matches "{typed.trim()}".</p>}
      </div>
    </>
  );
}

/** Search: go to an agent, a board or a screen, or run a command, by typing a few letters of its name. */
export function Find() {
  const open = useStore(ui, (state) => state.sheet?.kind === 'find');
  return (
    <Sheet open={open} label="Search or run a command" className="find">
      {open ? <FindBox /> : null}
    </Sheet>
  );
}
