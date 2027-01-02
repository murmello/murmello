import { useEffect, useState } from 'react';
import type { CookieSite, CookieSource } from '../../shell/bridge.ts';
import { Button, cx, Icon, IconButton } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { useStore } from '../model/store.ts';
import { type CookiesInto, closeSheet, ui } from '../model/ui.ts';
import { Sheet } from './Sheet.tsx';

const failures: Record<string, string> = {
  cookies_key_refused: 'macOS didn’t share the browser’s key, so its cookies can’t be read.',
  machine_not_found: 'That computer isn’t in your list any more.',
  cookies_unreadable: 'That browser’s cookies couldn’t be read.',
  cookies_source_missing: 'That browser isn’t on this Mac any more.',
  cookies_blocked: 'macOS keeps that browser’s cookies from Murmello: allow it in Full Disk Access.',
};
const RESTART = 'Quit and open Murmello again to import cookies: this window started before it could.';
const PATIENCE = 20_000;

const keyed = new Set(['Chrome', 'Arc', 'Dia', 'Comet', 'Brave', 'Edge', 'Vivaldi', 'Opera', 'Chromium']);

const nameOf = (source: CookieSource) => (source.profile ? `${source.browser} · ${source.profile}` : source.browser);

function settled<T>(asked: Promise<T>): Promise<T> {
  return Promise.race([
    asked,
    new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error('took too long')), PATIENCE)),
  ]);
}

function ImportCookies({ into }: { into: CookiesInto }) {
  const where = into.name;
  const shared = into.agent
    ? `Only ${where} gets these cookies, until you quit Murmello.`
    : into.machine === 'this'
      ? `Every agent on ${where} shares these cookies.`
      : `Every agent on ${where} that isn’t sandboxed shares these cookies.`;
  const web = shell()?.web;
  const [sources, setSources] = useState<CookieSource[] | null>(null);
  const [from, setFrom] = useState<CookieSource | null>(null);
  const [sites, setSites] = useState<CookieSite[] | null>(null);
  const [problem, setProblem] = useState<string | null>(web ? null : RESTART);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [bringing, setBringing] = useState(false);

  useEffect(() => {
    if (!web) return;
    let alive = true;
    settled(web.cookieSources()).then(
      (found) => alive && setSources(found),
      () => alive && setProblem(RESTART),
    );
    return () => {
      alive = false;
    };
  }, [web]);
  useEffect(() => {
    setSites(null);
    setChosen(new Set());
    if (!from || !web) return;
    setProblem(null);
    let alive = true;
    settled(web.cookieSites(from.id)).then(
      (read) => {
        if (!alive) return;
        if ('done' in read) setSites(read.done);
        else setProblem(failures[read.failed] ?? failures.cookies_unreadable!);
      },
      () => alive && setProblem(failures.cookies_unreadable!),
    );
    return () => {
      alive = false;
    };
  }, [from, web]);

  const all = sites ?? [];
  const every = all.length > 0 && all.every((each) => chosen.has(each.site));
  const flip = (site: string) =>
    setChosen((now) => {
      const next = new Set(now);
      if (next.has(site)) next.delete(site);
      else next.add(site);
      return next;
    });
  const flipAll = () => setChosen(every ? new Set() : new Set(all.map((each) => each.site)));
  const back = () => {
    setFrom(null);
    setProblem(null);
  };
  const bring = () => {
    if (!web || !from || !chosen.size || bringing) return;
    setBringing(true);
    setProblem(null);
    web.importCookies(from.id, [...chosen], into.machine, into.agent).then(
      (brought) => {
        setBringing(false);
        if ('failed' in brought) {
          setProblem(failures[brought.failed] ?? 'The cookies couldn’t be brought over.');
          return;
        }
        toast(
          `Brought ${brought.done} ${brought.done === 1 ? 'cookie' : 'cookies'} from ${nameOf(from)} to the Web tabs of ${where}`,
        );
        closeSheet();
      },
      () => {
        setBringing(false);
        setProblem('The cookies couldn’t be brought over.');
      },
    );
  };

  return (
    <div className="sheet-in cookies-in">
      <header className="ch">
        {from ? <IconButton icon="left" label="Other browsers" onClick={back} /> : null}
        <div className="grow">
          <h1>{from ? nameOf(from) : 'Import cookies'}</h1>
          <p>
            {from
              ? `In the Web tabs of ${where}, the sites you tick open signed in, as they are there.`
              : `Bring the cookies of another browser on this Mac, so its sites open signed in when you visit them in the Web tabs of ${where}.`}
          </p>
        </div>
      </header>
      {problem ? (
        <p className="cookies-note bad" role="alert">
          {problem}
        </p>
      ) : null}
      {from ? (
        <div className="cookies-list" role="group" aria-label={`Sites ${nameOf(from)} has cookies for`}>
          {sites === null && !problem ? <p className="cookies-wait">Reading its cookies…</p> : null}
          {sites && !sites.length ? <p className="cookies-wait">It has no cookies to bring over.</p> : null}
          {all.length ? (
            <label className="cookies-row all">
              <input type="checkbox" checked={every} onChange={flipAll} />
              <span className="grow">Every site</span>
              <small>{all.length}</small>
            </label>
          ) : null}
          {all.map((each) => (
            <label className={cx('cookies-row', chosen.has(each.site) && 'on')} key={each.site}>
              <input type="checkbox" checked={chosen.has(each.site)} onChange={() => flip(each.site)} />
              <span className="grow mono clip">{each.site}</span>
              <small>
                {each.cookies} {each.cookies === 1 ? 'cookie' : 'cookies'}
              </small>
            </label>
          ))}
        </div>
      ) : web && !problem ? (
        <div className="cookies-list" role="group" aria-label="Browsers">
          {sources === null ? <p className="cookies-wait">Looking for browsers…</p> : null}
          {sources && !sources.length ? (
            <p className="cookies-wait">
              No browser with cookies was found on this Mac. Safari, Chrome, Arc, Dia, Comet, Brave, Edge, Vivaldi,
              Opera, Chromium, Firefox and Zen are looked for.
            </p>
          ) : null}
          {sources?.map((each) =>
            each.blocked ? (
              <div className="cookies-source blocked" key={each.id}>
                <Icon name="lock" />
                <span className="grow">
                  <b>{each.browser}</b>
                  <small>macOS keeps its cookies from Murmello</small>
                </span>
                <Button kind="sec" small onClick={() => web?.openFullDiskAccess()}>
                  Allow…
                </Button>
              </div>
            ) : (
              <button type="button" className="cookies-source" key={each.id} onClick={() => setFrom(each)}>
                <Icon name="web" />
                <span className="grow">
                  <b>{each.browser}</b>
                  {each.profile ? <small>{each.profile}</small> : null}
                </span>
                <Icon name="right" size="sm" />
              </button>
            ),
          )}
        </div>
      ) : null}
      <div className="foot">
        <small className="grow cookies-note">
          {from
            ? keyed.has(from.browser)
              ? `macOS asks once to let Murmello use ${from.browser}’s key for its cookies.`
              : shared
            : sources?.some((each) => each.blocked)
              ? 'Allow opens Full Disk Access: turn Murmello on there, then quit and open it again.'
              : shared}
        </small>
        {from ? (
          <>
            <Button kind="quiet" small onClick={back}>
              Back
            </Button>
            <Button kind="pri" small disabled={!chosen.size || bringing} onClick={bring}>
              {bringing
                ? 'Importing…'
                : chosen.size
                  ? `Import ${chosen.size} ${chosen.size === 1 ? 'site' : 'sites'}`
                  : 'Import'}
            </Button>
          </>
        ) : (
          <Button kind="quiet" small onClick={closeSheet}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export function ImportCookiesSheet() {
  const into = useStore(ui, (state) => (state.sheet?.kind === 'import-cookies' ? state.sheet.into : null));
  return (
    <Sheet open={into !== null} label="Import cookies" className="cookies">
      {into !== null ? <ImportCookies into={into} /> : null}
    </Sheet>
  );
}
