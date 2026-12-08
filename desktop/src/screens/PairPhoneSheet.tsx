import { useCallback, useEffect, useRef, useState } from 'react';
import type { PairingView } from '../../shell/bridge.ts';
import { Button, Icon } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { useStore } from '../model/store.ts';
import { closeSheet, ui } from '../model/ui.ts';
import { errorWords } from '../model/words.ts';
import { useWorld } from '../world.tsx';
import { RemoteAccess } from './Machines.tsx';
import { Sheet } from './Sheet.tsx';

/** Where a pairing stands: being set up, its code shown, refused (a code of the shell's), its time up, or done. */
type Stand =
  | { at: 'opening' }
  | { at: 'shown'; view: PairingView }
  | { at: 'refused'; why: string }
  | { at: 'over' }
  | { at: 'paired' };

/** The space added around the code, in modules, to the two it comes with: a scanner finds the code by four. */
const QUIET = 2;

/** The code as a picture: dark on white in either theme, each run of dark modules one bar. */
function Code({ rows }: { rows: string[] }) {
  const side = rows.length + QUIET * 2;
  let bars = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] !== '1') continue;
      let end = x;
      while (row[end + 1] === '1') end += 1;
      bars += `M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  });
  return (
    <svg
      className="pairing-code"
      viewBox={`${-QUIET} ${-QUIET} ${side} ${side}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="The code the iPhone scans"
    >
      <rect x={-QUIET} y={-QUIET} width={side} height={side} fill="#fff" />
      <path d={bars} fill="#000" />
    </svg>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Pairing an iPhone: the code it scans, good once and for a few minutes, and what the phone may then do here. The
 *  pairing ends with the sheet. */
function PairPhone() {
  const pairing = shell()?.pairing;
  const mac = shell()?.platform === 'darwin';
  const here = useWorld((world) => world.machines).find((machine) => machine.kind === 'this');
  const [stand, setStand] = useState<Stand>({ at: 'opening' });
  const [left, setLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  // Only the latest pairing asked for is listened to: an earlier one's answer is dropped.
  const asked = useRef(0);

  const open = useCallback(() => {
    if (!pairing) return;
    asked.current += 1;
    const mine = asked.current;
    setStand({ at: 'opening' });
    setCopied(false);
    void pairing.start().then((outcome) => {
      if (mine !== asked.current) return;
      if ('done' in outcome) setStand({ at: 'shown', view: outcome.done });
      else if (outcome.failed !== 'pairing_ended') setStand({ at: 'refused', why: outcome.failed });
    });
  }, [pairing]);

  useEffect(() => {
    open();
    const stop = pairing?.onPaired(() => setStand({ at: 'paired' }));
    return () => {
      asked.current += 1;
      stop?.();
      pairing?.end();
    };
  }, [open, pairing]);

  const until = stand.at === 'shown' ? stand.view.until : null;
  useEffect(() => {
    if (until === null) return;
    const tick = () => {
      const seconds = Math.max(0, Math.round((until - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) setStand((now) => (now.at === 'shown' ? { at: 'over' } : now));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until]);

  const copy = () => {
    pairing?.copy();
    setCopied(true);
  };

  return (
    <div className="sheet-in pairing-in">
      <header className="ch">
        <div className="grow">
          <h1>Pair an iPhone</h1>
          <p>In Murmello on the iPhone, tap Scan a code and point it here.</p>
        </div>
      </header>
      <div className="pairing-stage" aria-live="polite">
        {stand.at === 'opening' ? <p>Getting a code ready…</p> : null}
        {stand.at === 'shown' ? (
          <>
            <Code rows={stand.view.rows} />
            <small>
              Good once, for <b>{clock(left)}</b>
            </small>
          </>
        ) : null}
        {stand.at === 'paired' ? (
          <>
            <span className="tile pairing-done">
              <Icon name="check" size="lg" />
            </span>
            <p>Paired. That iPhone now reaches this computer on its own.</p>
          </>
        ) : null}
        {stand.at === 'over' ? (
          <>
            <p>That code’s time is up.</p>
            <Button kind="sec" small onClick={open}>
              Show a new code
            </Button>
          </>
        ) : null}
        {stand.at === 'refused' ? (
          <>
            <p role="alert">
              {stand.why === 'pairing_ssh_off' && mac
                ? 'Remote Login is off on this Mac, so a phone can’t reach it. Turn it on in System Settings, under General, Sharing, then try again.'
                : errorWords(stand.why)}
            </p>
            <div className="row-gap">
              {stand.why === 'pairing_ssh_off' && mac ? (
                <Button kind="sec" small onClick={() => pairing?.openSharing()}>
                  Open Sharing settings
                </Button>
              ) : null}
              <Button kind="sec" small onClick={open}>
                Try again
              </Button>
            </div>
          </>
        ) : null}
      </div>
      {stand.at === 'shown' || here ? (
        <dl className="kv">
          {stand.at === 'shown' ? (
            <>
              <dt>Reached at</dt>
              <dd className="pairing-at mono">
                {stand.view.addresses.length
                  ? stand.view.addresses.map((address) => <span key={address}>{address}</span>)
                  : 'No address'}
              </dd>
            </>
          ) : null}
          {here ? (
            <>
              <dt>Your other computers</dt>
              <dd>
                <RemoteAccess machine={here} />
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <div className="foot">
        <small className="grow">The code lets one phone add its own key here, over SSH.</small>
        {stand.at === 'shown' ? (
          <Button kind="quiet" small onClick={copy}>
            {copied ? 'Copied' : 'Copy the code'}
          </Button>
        ) : null}
        <Button kind="pri" small onClick={closeSheet}>
          Done
        </Button>
      </div>
    </div>
  );
}

export function PairPhoneSheet() {
  const open = useStore(ui, (state) => state.sheet?.kind === 'pair-phone');
  return (
    <Sheet open={open} label="Pair an iPhone" className="pairing">
      {open ? <PairPhone /> : null}
    </Sheet>
  );
}
