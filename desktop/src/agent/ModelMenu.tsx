import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx, Icon } from '../kit.tsx';
import { placeBeside, placeBy, showAsPopover } from '../lib/place.ts';

const effortNames: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};
export const effortsNamed = (ids: string[]) => ids.map((id) => ({ id, name: effortNames[id] ?? id }));

const effortShort: Record<string, string> = { low: 'L', medium: 'M', high: 'H', xhigh: 'XH', max: 'Max' };

function modelShort(name: string): string {
  const { family, version } = familyOf(name);
  return `${family.charAt(0).toUpperCase()}${version.length ? version.join('.') : ''}`;
}

type Model = { id: string; name: string };

function familyOf(name: string): { family: string; version: number[] } {
  const found = /^(.*?)\s+(\d+(?:\.\d+)*)\b/.exec(name);
  if (!found) return { family: name, version: [] };
  return { family: found[1]!.trim(), version: found[2]!.split('.').map(Number) };
}

const newer = (a: number[], b: number[]) => {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
};

function modelOf(models: Model[], id: string | null): Model | undefined {
  if (!id) return models[0];
  const exact = models.find((each) => each.id === id);
  if (exact) return exact;
  const said = id.toLowerCase();
  const { latest } = splitModels(models);
  return (
    latest.find((each) => {
      const family = familyOf(each.name).family.toLowerCase();
      return family && said.includes(family);
    }) ?? models[0]
  );
}

export function splitModels(models: Model[]): { latest: Model[]; older: Model[] } {
  const best = new Map<string, { model: Model; version: number[] }>();
  for (const model of models) {
    const { family, version } = familyOf(model.name);
    const held = best.get(family);
    if (!held || newer(version, held.version)) best.set(family, { model, version });
  }
  const latest = models.filter((model) => best.get(familyOf(model.name).family)?.model === model);
  const older = models
    .filter((model) => !latest.includes(model))
    .sort((a, b) => (newer(familyOf(a.name).version, familyOf(b.name).version) ? -1 : 1));
  return { latest, older };
}

export function ModelMenu({
  models,
  model,
  efforts,
  effort,
  fast,
  onModel,
  onEffort,
  onFast,
  defaultEffort = false,
}: {
  models: Model[];
  model: string | null;
  efforts: { id: string; name: string }[];
  effort: string | null;
  fast: boolean | null;
  onModel: (id: string) => void;
  onEffort: (id: string) => void;
  onFast: (on: boolean) => void;
  defaultEffort?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const resting = useRef<number | undefined>(undefined);
  const [side, setSide] = useState<{ which: 'effort' | 'more'; row: DOMRect } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const id = useId();
  const chosen = modelOf(models, model);
  const effortNow = efforts.find((each) => each.id === effort);
  const { latest, older } = splitModels(models);
  const ticked = chosen?.id ?? null;

  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') {
        setOpen(false);
        setSide(null);
      }
    };
    node.addEventListener('toggle', toggled);
    return () => node.removeEventListener('toggle', toggled);
  }, []);

  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!node) return;
    showAsPopover(node, open);
    if (open && anchor) placeBy(node, anchor);
  }, [open]);

  useLayoutEffect(() => {
    const node = beside.current;
    const menu = list.current;
    if (!node || !menu || !side) return;
    const box = menu.getBoundingClientRect();
    const up = button.current ? box.bottom <= button.current.getBoundingClientRect().top : false;
    placeBeside(node, side.row, box, 8, up);
  }, [side]);

  const pick = (done: () => void) => {
    setOpen(false);
    setSide(null);
    done();
    button.current?.focus();
  };
  const opensNow = (which: 'effort' | 'more') => (event: { currentTarget: HTMLElement }) => {
    window.clearTimeout(resting.current);
    setSide({ which, row: event.currentTarget.getBoundingClientRect() });
  };
  const opens = (which: 'effort' | 'more') => (event: { currentTarget: HTMLElement }) => {
    const row = event.currentTarget.getBoundingClientRect();
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setSide({ which, row }), 220);
  };
  const leaves = () => window.clearTimeout(resting.current);
  const closesSide = () => {
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setSide(null), 220);
  };
  const effortChoices = defaultEffort ? [{ id: '', name: 'Default' }, ...efforts] : efforts;

  const modelRow = (each: Model) => (
    <button
      type="button"
      className="mi"
      role="menuitemradio"
      aria-checked={each.id === ticked}
      key={each.id}
      onMouseEnter={side?.which === 'more' && latest.includes(each) ? closesSide : undefined}
      onClick={() => pick(() => onModel(each.id))}
    >
      <span className="grow">
        <b>{each.name}</b>
      </span>
      {each.id === ticked ? <Icon name="check" size="sm" /> : null}
    </button>
  );

  return (
    <>
      <button
        type="button"
        className={cx('chip pick model-chip', open && 'open')}
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Model: ${chosen?.name ?? 'its default'}${effortNow ? `, ${effortNow.name} effort` : ''}`}
        disabled={!models.length}
        onClick={() => setOpen(!open)}
      >
        <span className="clip long">{chosen?.name ?? 'Model'}</span>
        <span className="short">{chosen ? modelShort(chosen.name) : 'Model'}</span>
        {effortNow ? <span className="quiet long">{effortNow.name}</span> : null}
        {effortNow ? <span className="quiet short">{effortShort[effortNow.id] ?? effortNow.name}</span> : null}
        {fast ? <span className="fast-mark">Fast</span> : null}
        <Icon name="down" size="sm" />
      </button>
      <div className="menu picks model-menu" id={id} ref={list} role="menu" popover="auto" hidden={!open}>
        {open ? (
          <>
            {latest.map(modelRow)}
            {efforts.length || older.length ? <hr /> : null}
            {efforts.length ? (
              <button
                type="button"
                className={cx('mi', side?.which === 'effort' && 'on')}
                aria-haspopup="menu"
                aria-expanded={side?.which === 'effort'}
                onMouseEnter={opens('effort')}
                onMouseLeave={leaves}
                onClick={opensNow('effort')}
              >
                <span className="grow">
                  <b>Effort</b>
                </span>
                <span className="now">{effortNow?.name ?? 'Default'}</span>
                <Icon name="right" size="sm" />
              </button>
            ) : null}
            {older.length ? (
              <button
                type="button"
                className={cx('mi', side?.which === 'more' && 'on')}
                aria-haspopup="menu"
                aria-expanded={side?.which === 'more'}
                onMouseEnter={opens('more')}
                onMouseLeave={leaves}
                onClick={opensNow('more')}
              >
                <span className="grow">
                  <b>More models</b>
                </span>
                {older.some((each) => each.id === ticked) ? <span className="now">{chosen?.name}</span> : null}
                <Icon name="right" size="sm" />
              </button>
            ) : null}
            {fast !== null ? (
              <>
                <hr />
                {/* biome-ignore lint/a11y/noStaticElementInteractions: resting here only puts away the list beside */}
                <div className="model-section" onMouseEnter={closesSide}>
                  <span className="grow">
                    <b>Fast mode</b>
                    <small>Answers faster, at a higher cost</small>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    className={cx('switch', fast && 'on')}
                    aria-checked={fast}
                    aria-label="Fast mode"
                    onClick={() => onFast(!fast)}
                  />
                </div>
              </>
            ) : null}
            {side ? (
              <div
                className="menu model-beside"
                ref={beside}
                role="menu"
                onMouseEnter={() => window.clearTimeout(resting.current)}
              >
                {side.which === 'effort'
                  ? effortChoices.map((each) => (
                      <button
                        type="button"
                        className="mi"
                        role="menuitemradio"
                        aria-checked={each.id === (effort ?? '')}
                        key={each.id}
                        onClick={() => pick(() => onEffort(each.id))}
                      >
                        <span className="grow">
                          <b>{each.name}</b>
                        </span>
                        {each.id === (effort ?? '') ? <Icon name="check" size="sm" /> : null}
                      </button>
                    ))
                  : older.map(modelRow)}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
