import { useEffect, useRef, useState } from 'react';
import * as at from '../../shell/web-address.ts';
import { Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { opening } from '../model/dev-servers.ts';
import { addElement, pictureName, withPicture } from '../model/elements.ts';
import { answerAsk, askWords, pageAsks } from '../model/page-asks.ts';
import { useStore } from '../model/store.ts';
import type { Agent } from '../model/types.ts';
import { addToDraft, type TabId, tabsOf, ui, viewOf } from '../model/ui.ts';
import type { BrowserSource, Port } from '../model/web.ts';
import { closeWebPage, linkAsked, openWebPage } from '../model/web-pages.ts';
import { useReached, useSource, useWorld } from '../world.tsx';
import { type PageHeard, type PageView, pageViews } from './page-view.ts';
import type { Picked } from './pick-element.ts';
import { WebMenu, type WebTool } from './WebMenu.tsx';

export function WebPane({
  agent,
  showing,
  first,
  tab,
}: {
  agent: Agent;
  showing: boolean;
  first: boolean;
  tab: TabId;
}) {
  const source = useSource();
  return source.browser ? (
    <LiveWeb agent={agent} browser={source.browser} showing={showing} first={first} tab={tab} />
  ) : (
    <div className="pane p-web" role="tabpanel" aria-label="Web">
      <Empty icon="web" title="No page to show">
        Pages show in the Murmello app.
      </Empty>
    </div>
  );
}

const keyOf = (agent: string) => `murmello.web.${agent}`;

function keptAddress(agent: string): string | null {
  try {
    return localStorage.getItem(keyOf(agent));
  } catch {
    return null;
  }
}
function keepAddress(agent: string, address: string): void {
  try {
    localStorage.setItem(keyOf(agent), address);
  } catch {}
}

interface Kept {
  agent: string;
  tab: TabId;
  view: PageView;
  heard: { now: PageHeard };
  asked: at.Target | null;
  address: string;
  release(): void;
}
const kept = new Map<string, Kept>();
const keptKey = (agent: string, tab: TabId) => `${agent}\n${tab}`;
const tabOpen = (agent: string, tab: TabId) => {
  const { upper, lower } = tabsOf(viewOf(ui.get(), agent));
  return upper.includes(tab) || lower.includes(tab);
};

export function useKeptPages(): void {
  const ids = useWorld((world) => world.agents.map((each) => each.id).join('\n'));
  useEffect(() => {
    if (!ids) return;
    const here = new Set(ids.split('\n'));
    const sweep = () => {
      for (const [key, page] of kept) {
        if (here.has(page.agent) && tabOpen(page.agent, page.tab)) continue;
        kept.delete(key);
        page.release();
      }
    };
    sweep();
    return ui.subscribe(sweep);
  }, [ids]);
}

const failure = (why: string) =>
  `This page didn’t load: ${
    why
      .replace(/^(net::)?ERR_/, '')
      .replaceAll('_', ' ')
      .toLowerCase() || 'it failed'
  }.`;

const SOCKS_FAILED = -120;

function LiveWeb({
  agent,
  browser,
  showing,
  first,
  tab,
}: {
  agent: Agent;
  browser: BrowserSource;
  showing: boolean;
  first: boolean;
  tab: TabId;
}) {
  const source = useSource();
  const key = keptKey(agent.id, tab);
  const [was] = useState(() => kept.get(key) ?? null);
  const far = browser.elsewhere(agent.id);
  const reached = useReached(agent.machine);
  const machineName = useWorld(
    (world) => world.machines.find((each) => each.id === agent.machine)?.name ?? 'this computer',
  );
  const [ports, setPorts] = useState<Port[]>([]);
  const [listed, setListed] = useState(false);
  const [asleep, setAsleep] = useState(false);
  const [address, setAddress] = useState(was?.address ?? '');
  const [text, setText] = useState(was?.address ?? '');
  const [focused, setFocused] = useState(false);
  const [opened, setOpened] = useState(was !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [moves, setMoves] = useState({ back: false, forward: false, loading: false });
  const [picking, setPicking] = useState(false);
  const pickings = useRef(0);
  const slot = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const view = useRef<PageView | null>(was?.view ?? null);
  const asked = useRef<at.Target | null>(was?.asked ?? null);
  const started = useRef(was !== null);
  const alive = useRef(true);
  const problemNow = useRef(problem);
  problemNow.current = problem;
  const focusedNow = useRef(focused);
  focusedNow.current = focused;
  const showingNow = useRef(showing);
  showingNow.current = showing;
  const addressNow = useRef(address);
  addressNow.current = address;

  const show = (words: string) => {
    setAddress(words);
    if (!focusedNow.current) setText(words);
    if (words && first) keepAddress(agent.id, words);
  };
  const stepped = (loading?: boolean) => {
    const page = view.current;
    setMoves((now) => ({
      back: page?.canGoBack() ?? false,
      forward: page?.canGoForward() ?? false,
      loading: loading ?? now.loading,
    }));
  };
  const heard = useRef<{ now: PageHeard }>(
    was?.heard ?? { now: { moved: () => {}, loading: () => {}, failed: () => {} } },
  );
  heard.current.now = {
    moved: (url) => {
      const words = at.display(url);
      if (!words) return;
      const read = at.parse(words);
      if (read.kind !== 'invalid') asked.current = read;
      show(words);
      setProblem(null);
      stepped();
    },
    loading: (on) => stepped(on),
    failed: (code, why) => {
      if (code === -3) return;
      const silent = far !== null && code === SOCKS_FAILED && asked.current?.kind === 'port';
      setProblem(silent ? `Nothing ${agent.name} runs on ${far} answers there.` : failure(why));
    },
  };
  const loads = useRef(0);
  const load = async (url: string) => {
    const run = ++loads.current;
    try {
      const partition = view.current ? '' : await browser.partition(agent.id);
      if (!alive.current || run !== loads.current) return;
      if (!view.current) {
        view.current = pageViews.make(
          {
            moved: (to) => heard.current.now.moved(to),
            loading: (on) => heard.current.now.loading(on),
            failed: (code, why) => heard.current.now.failed(code, why),
          },
          partition,
        );
        view.current.place(showingNow.current && !problemNow.current ? slot.current : null);
      }
      view.current.load(url);
    } catch {
      if (alive.current) setProblem(`${far ?? 'This computer'} can’t be reached.`);
    }
  };

  const go = (target: at.Target) => {
    started.current = true;
    if (target.kind === 'invalid') {
      setNote(target.why);
      return;
    }
    setNote(null);
    setProblem(null);
    asked.current = target;
    setOpened(true);
    if (target.kind === 'web') {
      show(target.url);
      void load(target.url);
      return;
    }
    show(at.address(target.port, target.path));
    void load(at.pageURL(target.port, target.path));
  };
  const refresh = async (): Promise<Port[] | null> => {
    try {
      const found = (await source.ports?.(agent.id)) ?? { ports: [], asleep: false };
      if (!alive.current) return null;
      setPorts(found.ports);
      setAsleep(found.asleep);
      return found.ports;
    } catch {
      return null;
    } finally {
      if (alive.current) setListed(true);
    }
  };
  const retry = () => {
    setProblem(null);
    if (asked.current) go(asked.current);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, each time the machine is back
  useEffect(() => {
    if (reached && problemNow.current) retry();
  }, [reached]);
  const submit = (written: string) => {
    const target = at.typed(written);
    const words = at.shown(target);
    if (words) {
      setText(words);
      field.current?.blur();
    }
    go(target);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: on coming and leaving only; the agent and tab stay for the life of the pane
  useEffect(() => {
    alive.current = true;
    const found = kept.get(key);
    kept.delete(key);
    if (found && !view.current) {
      view.current = found.view;
      found.heard.now = heard.current.now;
      heard.current = found.heard;
      asked.current = found.asked;
      started.current = true;
      setOpened(true);
      show(found.address);
    }
    if (found || was) {
      const url = view.current?.url();
      if (url) heard.current.now.moved(url);
      else stepped();
    }
    return () => {
      alive.current = false;
      const shown = view.current;
      if (shown && tabOpen(agent.id, tab)) {
        shown.place(null);
        kept.set(key, {
          agent: agent.id,
          tab,
          view: shown,
          heard: heard.current,
          asked: asked.current,
          address: addressNow.current,
          release: () => shown.dispose(),
        });
        return;
      }
      shown?.dispose();
      view.current = null;
    };
  }, []);
  useEffect(() => {
    view.current?.place(showing && !problem ? slot.current : null);
  }, [showing, problem]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: its first look, once, the first time the tab is shown
  useEffect(() => {
    if (!showing || started.current) return;
    started.current = true;
    const link = linkAsked.take(agent.id, tab);
    if (link) {
      go(at.typed(link));
      void refresh();
      return;
    }
    if (!first) {
      void refresh();
      field.current?.focus();
      return;
    }
    const last = keptAddress(agent.id);
    if (last) {
      go(at.typed(last));
      void refresh();
      return;
    }
    void refresh().then((found) => {
      const usual = at.firstChoice((found ?? []).map((each) => each.port));
      if (usual !== null && alive.current && !asked.current) go({ kind: 'port', port: usual, path: '/' });
    });
  }, [showing]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: listens once for the life of the tab; go reads the latest state through refs
  useEffect(() => {
    if (!first) return;
    const take = () => {
      const asking = opening.take(agent.id);
      if (asking !== undefined) go({ kind: 'port', port: asking, path: '/' });
    };
    take();
    return opening.subscribe(take);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: listens once for the life of the tab; go reads the latest state through refs
  useEffect(
    () =>
      linkAsked.subscribe(() => {
        if (!started.current) return;
        const link = linkAsked.take(agent.id, tab);
        if (link) go(at.typed(link));
      }),
    [],
  );
  useEffect(() => {
    if (!opened || !address) return;
    openWebPage(agent.id, { tab, address, page: () => view.current?.id() ?? null });
  }, [agent.id, tab, opened, address]);
  useEffect(() => () => closeWebPage(agent.id, tab), [agent.id, tab]);

  const pick = async () => {
    const shown = view.current;
    if (!shown) return;
    if (picking) return shown.stopPicking();
    const run = ++pickings.current;
    setPicking(true);
    const picked = await shown.pick();
    if (!alive.current || run !== pickings.current) return;
    setPicking(false);
    if (picked) void mention(picked);
  };
  const mention = async (picked: Picked) => {
    const element = addElement(agent.id, picked, address);
    const id = view.current?.id() ?? null;
    const png =
      id === null
        ? null
        : await shell()
            ?.web.screenshot(id, picked.part)
            .catch(() => null);
    if (!png) return;
    const file = new File([png], pictureName(element), { type: 'image/png' });
    source.attach(agent.id, file).then(
      (path) => withPicture(agent.id, element.id, path, file),
      () => toast('The element’s screenshot couldn’t be attached; its HTML goes without it.'),
    );
  };
  useEffect(() => {
    if (!picking) return;
    if (!showing) return view.current?.stopPicking();
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      view.current?.stopPicking();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [showing, picking]);

  const suggesting = ports.length > 0 && (focused || !text);
  const cookiesInto =
    far && agent.sandboxed
      ? { machine: agent.machine, agent: agent.id, name: `${agent.name} on ${machineName}` }
      : { machine: agent.machine, agent: null, name: machineName };
  const pageId = () => view.current?.id() ?? null;
  const asks = useStore(pageAsks, (all) => all);
  const ask = opened ? asks[pageId() ?? -1]?.[0] : undefined;
  const outside = () => {
    const url = view.current?.url();
    if (url && /^https?:/i.test(url)) browser.outside(url);
  };
  const onlyHere = far !== null && at.parse(address).kind === 'port';
  const mentionPage = () => addToDraft(agent.id, `@${tab} `);
  const tools: WebTool[] = opened
    ? [
        picking
          ? { icon: 'pointer', name: 'Stop picking', note: null, run: () => void pick() }
          : { icon: 'pointer', name: 'Pick an element', note: `To point ${agent.name} at`, run: () => void pick() },
        {
          icon: 'at',
          name: 'Mention this page',
          note: `In your reply, for ${agent.name} to read`,
          run: mentionPage,
        },
        ...(onlyHere ? [] : [{ icon: 'open', name: 'Open in your browser', note: null, run: outside }]),
      ]
    : [];

  return (
    <div className="pane p-web" role="tabpanel" aria-label="Web">
      <div className="tbar">
        <IconButton icon="left" label="Back" disabled={!moves.back} onClick={() => view.current?.back()} />
        <IconButton icon="right" label="Forward" disabled={!moves.forward} onClick={() => view.current?.forward()} />
        <IconButton
          icon="reload"
          label="Reload"
          onClick={() => {
            if (problem) retry();
            else if (view.current?.url()) view.current.reload();
            else if (asked.current) go(asked.current);
            void refresh();
          }}
        />
        <label className={cx('field sm address', note && 'bad', opened && 'outward')}>
          <Icon name="web" size="sm" />
          <input
            ref={field}
            type="text"
            className="mono"
            value={text}
            placeholder="Type a URL"
            aria-label="Address"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setText(event.target.value);
              setNote(null);
            }}
            onFocus={() => {
              setFocused(true);
              void refresh();
            }}
            onBlur={() => {
              setFocused(false);
              if (!note) setText(address);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit(event.currentTarget.value);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setNote(null);
                setText(address);
                event.currentTarget.blur();
              }
            }}
          />
          {opened && !onlyHere ? <IconButton icon="open" small label="Open in your browser" onClick={outside} /> : null}
        </label>
        <IconButton
          icon="pointer"
          className="roomy"
          label={picking ? 'Stop picking (Esc)' : `Pick an element to point ${agent.name} at`}
          on={picking}
          aria-pressed={picking}
          disabled={!opened}
          onClick={() => void pick()}
        />
        <IconButton
          icon="at"
          className="roomy"
          label={
            opened
              ? `Mention this page in your reply, for ${agent.name} to read: a screenshot of all of it goes with it`
              : 'Open a page to mention it in your reply'
          }
          disabled={!opened}
          onClick={mentionPage}
        />
        <WebMenu into={cookiesInto} page={pageId} address={address} tools={tools} />
      </div>
      {note ? (
        <p className="wnote" role="alert">
          {note}
        </p>
      ) : null}
      {suggesting ? (
        <div className="wports" role="group" aria-label="What it is serving">
          {ports.map((each) => (
            <button
              type="button"
              key={each.port}
              title={`Open ${at.address(each.port, '/')}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => submit(at.address(each.port, '/'))}
            >
              {each.process ? `${each.port} · ${each.process}` : each.port}
            </button>
          ))}
        </div>
      ) : null}
      {ask ? (
        <div className="wask" role="alertdialog" aria-label="The page asks for something" key={ask.id}>
          <p>{askWords(ask, machineName)}</p>
          <Button kind="sec" small onClick={() => answerAsk(ask, false)}>
            Don’t allow
          </Button>
          <Button kind="sec" small onClick={() => answerAsk(ask, true)}>
            Allow until you quit
          </Button>
        </div>
      ) : null}
      <div className="view" hidden={!opened}>
        <div className="frame page" ref={slot} />
        {problem ? (
          <div className="wproblem" role="alert">
            <p>{reached || !far ? problem : `${far} can’t be reached.`}</p>
            <Button kind="sec" small onClick={retry}>
              Retry
            </Button>
          </div>
        ) : null}
      </div>
      {opened ? null : listed && !ports.length ? (
        <Empty icon="web" title={asleep ? `${agent.name} isn’t running` : 'No page to show'}>
          {asleep
            ? 'Message it or open its terminal to wake it, then reload, or type a port.'
            : `When ${agent.name} starts a server, its page opens here. Or type a port.`}
        </Empty>
      ) : (
        <p className="wmsg">{at.words.hint}</p>
      )}
    </div>
  );
}
