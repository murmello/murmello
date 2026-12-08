import { useEffect, useRef, useState } from 'react';
import * as at from '../../shell/web-address.ts';
import { Button, cx, Empty, Icon, IconButton } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { opening } from '../model/dev-servers.ts';
import { addElement, pictureName, withPicture } from '../model/elements.ts';
import type { Agent } from '../model/types.ts';
import { addToDraft, type TabId, tabsOf, ui, viewOf } from '../model/ui.ts';
import type { BrowserSource, Port } from '../model/web.ts';
import { closeWebPage, linkAsked, openWebPage } from '../model/web-pages.ts';
import { useSource, useWorld } from '../world.tsx';
import { type PageHeard, type PageView, pageViews } from './page-view.ts';
import type { Picked } from './pick-element.ts';
import { WebMenu, type WebTool } from './WebMenu.tsx';

/** Web: a page from the agent's own dev server, or of the web, in a browser of the app's own. `first`: the agent's
 *  first Web tab, which opens where it was last and takes a dev server's chip; another opens empty. */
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

/** The address an agent's Web tab showed last, kept on this machine; null when none is. */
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
  } catch {
    // Storage this page can't use: the address lasts as long as the page.
  }
}

/** A Web tab's page and what goes with it, kept while the tab is open: its pane goes whenever another agent or screen
 *  is shown, or the tab moves to the other island, and its pane then comes back to the page as it was. */
interface Kept {
  agent: string;
  tab: TabId;
  view: PageView;
  /** Where the page tells what happens on it: the pane showing it now. */
  heard: { now: PageHeard };
  asked: at.Target | null;
  address: string;
  /** Closes the page. */
  release(): void;
}
const kept = new Map<string, Kept>();
const keptKey = (agent: string, tab: TabId) => `${agent}\n${tab}`;
const tabOpen = (agent: string, tab: TabId) => {
  const { upper, lower } = tabsOf(viewOf(ui.get(), agent));
  return upper.includes(tab) || lower.includes(tab);
};

/** Lets go of the kept pages no tab shows any more: their tab closed while another agent was shown, or their agent
 *  gone. An empty list of agents is the engine not read yet, not every agent gone. */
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

/** The browser's words for a failed load (`ERR_CONNECTION_REFUSED`), as a person reads them. */
const failure = (why: string) =>
  `This page didn’t load: ${
    why
      .replace(/^(net::)?ERR_/, '')
      .replaceAll('_', ' ')
      .toLowerCase() || 'it failed'
  }.`;

/** The Web tab as a browser, as the Swift app's (`AgentWeb`, `AgentWebBody`): an address bar, and the page. localhost
 *  is this computer, which is the agent's machine where the agent works here: its ports are loaded as they are, and
 *  the bar says them as the agent prints them. An agent on another machine has its servers there, where a Web tab
 *  doesn't reach: its localhost is refused, with why, and never shows this computer's instead. Anything else is the
 *  web, loaded as it is. The ports the agent's machine is seen listening on are only suggestions, and the first look's
 *  choice: a server started after it, or with sudo, is typed in the bar. The address the agent's first Web tab showed
 *  last is kept for the agent. */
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
  /** The page this tab showed before its pane went, kept for it (`Kept`). */
  const [was] = useState(() => kept.get(key) ?? null);
  /** Why the agent's own pages can't be shown here (its machine isn't this one), or null where they can. */
  const far = browser.unreachable(agent.id);
  const [ports, setPorts] = useState<Port[]>([]);
  const [listed, setListed] = useState(false);
  const [asleep, setAsleep] = useState(false);
  /** The bar's words for the page shown, or being opened. */
  const [address, setAddress] = useState(was?.address ?? '');
  const [text, setText] = useState(was?.address ?? '');
  const [focused, setFocused] = useState(false);
  /** A page was asked for: the page is shown from then on. */
  const [opened, setOpened] = useState(was !== null);
  /** What the page's room says instead of the page, and whether Retry asks again. */
  const [problem, setProblem] = useState<{ words: string; retry: boolean } | null>(null);
  /** Why what was typed didn't open, under the bar; the page stays as it was. */
  const [note, setNote] = useState<string | null>(null);
  const [moves, setMoves] = useState({ back: false, forward: false, loading: false });
  /** An element is being picked on the page. */
  const [picking, setPicking] = useState(false);
  /** Counts the pickings: one ended by another, or by the tab going, answers nothing. */
  const pickings = useRef(0);
  const slot = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const view = useRef<PageView | null>(was?.view ?? null);
  /** What Retry asks for again. */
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
  /** What the page tells, heard by this pane while it is there. */
  const heard = useRef<{ now: PageHeard }>(
    was?.heard ?? { now: { moved: () => {}, loading: () => {}, failed: () => {} } },
  );
  heard.current.now = {
    // The page moved (a link, a redirect, its history, or its own script): the bar follows it.
    moved: (url) => {
      const words = at.display(url);
      if (!words) return;
      const read = at.parse(words);
      if (read.kind !== 'invalid') asked.current = read;
      show(words);
      // A page that took itself to localhost, for an agent whose localhost isn't this computer, isn't shown either.
      setProblem(far && read.kind === 'port' ? { words: far, retry: false } : null);
      stepped();
    },
    loading: (on) => stepped(on),
    failed: (code, why) => {
      // Sent elsewhere before it loaded: not a failure.
      if (code !== -3) setProblem({ words: failure(why), retry: true });
    },
  };
  /** The page, made the first time one is asked for. */
  const page = (): PageView => {
    if (view.current) return view.current;
    const made = pageViews.make({
      moved: (url) => heard.current.now.moved(url),
      loading: (on) => heard.current.now.loading(on),
      failed: (code, why) => heard.current.now.failed(code, why),
    });
    view.current = made;
    made.place(showingNow.current && !problemNow.current ? slot.current : null);
    return made;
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
      page().load(target.url);
      return;
    }
    show(at.address(target.port, target.path));
    // The port is this computer's. An agent on another machine has it there: said, and nothing of this computer's
    // loaded under its address.
    if (far) setProblem({ words: far, retry: false });
    else page().load(at.pageURL(target.port, target.path));
  };
  /** Reads the ports the agent's machine is seen listening on, for the suggestions: never wakes it, never opens one. */
  const refresh = async (): Promise<Port[] | null> => {
    try {
      const found = (await source.ports?.(agent.id)) ?? { ports: [], asleep: false };
      if (!alive.current) return null;
      setPorts(found.ports);
      setAsleep(found.asleep);
      return found.ports;
    } catch {
      // Suggestions only: the next read has them.
      return null;
    } finally {
      if (alive.current) setListed(true);
    }
  };
  const retry = () => {
    setProblem(null);
    if (asked.current) go(asked.current);
  };
  const submit = (written: string) => {
    const target = at.typed(written);
    const words = at.shown(target);
    if (words) {
      setText(words);
      field.current?.blur();
    }
    go(target);
  };

  // The pane holds the page while it is there. Leaving, it keeps the page for the tab while the tab is open (another
  // agent shown, the tab moved to the other island), and closes it with the tab.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on coming and leaving only; the agent and tab stay for the life of the pane
  useEffect(() => {
    alive.current = true;
    // A page kept for this tab by the pane before this one: one that went before this came (another agent shown, then
    // this one again), read as this pane was made; or one that goes as this comes, in the same change (the tab moved
    // to the other island), kept just now.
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
    // Back to a page kept: the bar says where it went meanwhile, and its history what it can go to.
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
  // The page lies over its room while the tab is shown, and not over why it couldn't load.
  useEffect(() => {
    view.current?.place(showing && !problem ? slot.current : null);
  }, [showing, problem]);
  // Its first look, the first time the tab is shown: a link from a reply it was opened for, else the address it showed
  // last, else the usual dev port if the agent's machine is seen listening on one, else an empty bar. Another Web tab
  // opens empty, as a browser's new tab does: its bar has the keyboard and offers the agent's servers.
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
      // What an agent on another machine serves isn't opened by itself: it would only be refused.
      const usual = far ? null : at.firstChoice((found ?? []).map((each) => each.port));
      if (usual !== null && alive.current && !asked.current) go({ kind: 'port', port: usual, path: '/' });
    });
  }, [showing]);
  // A dev server's chip pressed (`DevServers`): its port opens in the first Web tab.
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
  // A link in a reply asked to open in this tab once it was showing (`openLink`).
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
  // The page shown, for a reply to mention (`@web`): the agent is sent a picture of all of it, read when it is sent.
  useEffect(() => {
    if (!opened || !address) return;
    openWebPage(agent.id, { tab, address, page: () => view.current?.id() ?? null });
  }, [agent.id, tab, opened, address]);
  useEffect(() => () => closeWebPage(agent.id, tab), [agent.id, tab]);

  /** Picks an element on the page, or ends the picking going on: the one picked goes in the reply box, where it is and
   *  its HTML, with a screenshot of it alone. */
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
  // Picking ends with the tab hidden, and at Escape in the app as well as in the page: the keyboard stays where it was
  // when the picking began.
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

  const suggesting = !far && ports.length > 0 && (focused || !text);
  const pageId = () => view.current?.id() ?? null;
  const outside = () => {
    const url = view.current?.url();
    if (url && /^https?:/i.test(url)) browser.outside(url);
  };
  const mentionPage = () => addToDraft(agent.id, `@${tab} `);
  /** What the top row does with the page, as rows of the menu: a tab too narrow for them up there shows them here. */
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
        { icon: 'open', name: 'Open in your browser', note: null, run: outside },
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
            if (problem?.retry) retry();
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
          {opened ? <IconButton icon="open" small label="Open in your browser" onClick={outside} /> : null}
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
        <WebMenu page={pageId} address={address} tools={tools} />
      </div>
      {note ? (
        <p className="wnote" role="alert">
          {note}
        </p>
      ) : null}
      {suggesting ? (
        <div className="wports" role="group" aria-label="What it is serving">
          {ports.map((each) => (
            // Before the field loses the keyboard, so the row is still there to be pressed.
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
      <div className="view" hidden={!opened}>
        <div className="frame page" ref={slot} />
        {problem ? (
          <div className="wproblem" role="alert">
            <p>{problem.words}</p>
            {problem.retry ? (
              <Button kind="sec" small onClick={retry}>
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {opened ? null : far ? (
        <Empty icon="web" title="Its servers can’t be shown here">
          {far} A page of the web opens as usual: type its address.
        </Empty>
      ) : listed && !ports.length ? (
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
