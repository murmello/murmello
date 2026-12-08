/**
 * The aligner: a design tool in the dev build only (`npm run dev`), switched on and off with Control-Option-G. It lays
 * a layer over the window in which a click picks the element under the pointer, and the picked element is moved by
 * dragging it or with the arrow keys (half a pixel a press, two with Shift). It traces lines through what each element
 * draws, its ink rather than its box: a glyph's strokes, a wordmark's letters. Lines that meet another element's
 * within a quarter of a pixel turn green. The macOS window buttons are traced too, from where the shell puts them; their
 * outlines are drawn as ghosts, so the top and size can be set until the ghosts sit on the real buttons.
 *
 * Moves are made with an inline `translate` on the element and are lost on reload; "Copy CSS" copies each moved
 * element's rule, its selector with the `translate` it ended at, to be written into the stylesheets.
 */

type Box = { left: number; top: number; right: number; bottom: number };
type Moved = { element: Element; base: [number, number]; delta: [number, number] };

/** Where the shell puts the macOS buttons (`trafficLightPosition` in `shell/main.ts`): its x and y, and their spacing. */
const LIGHTS = { x: 14, y: 20, spacing: 20 };
const MATCH = 0.25;
const SVG = 'http://www.w3.org/2000/svg';

let layer: HTMLDivElement | null = null;
let lines: SVGSVGElement | null = null;
let panel: HTMLDivElement | null = null;
let selected: Element | null = null;
const moved = new Map<Element, Moved>();
const lights = { top: LIGHTS.y, size: 14, shown: true };
const inks = new Map<string, Box | 'pending' | null>();
let timer = 0;

export function install() {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey && event.altKey && event.code === 'KeyG') {
        event.preventDefault();
        if (layer) close();
        else open();
        return;
      }
      if (layer) nudge(event);
    },
    true,
  );
}

function open() {
  layer = document.createElement('div');
  layer.setAttribute(
    'style',
    'position:fixed;inset:0;z-index:2147483646;cursor:crosshair;-webkit-app-region:no-drag;app-region:no-drag',
  );
  lines = document.createElementNS(SVG, 'svg');
  lines.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible');
  layer.append(lines);
  layer.addEventListener('pointerdown', press);
  panel = document.createElement('div');
  panel.setAttribute(
    'style',
    'position:fixed;right:12px;bottom:40px;z-index:2147483647;width:300px;padding:10px 12px;border-radius:10px;background:rgba(20,20,22,.92);color:#eee;font:11.5px/1.5 ui-monospace,Menlo,monospace;box-shadow:0 8px 24px rgba(0,0,0,.3);-webkit-app-region:no-drag;app-region:no-drag',
  );
  panel.addEventListener('input', fromPanel);
  panel.addEventListener('click', fromPanel);
  document.body.append(layer, panel);
  timer = window.setInterval(draw, 300);
  draw();
}

function close() {
  window.clearInterval(timer);
  layer?.remove();
  panel?.remove();
  layer = lines = panel = null;
  shownPanel = '';
  selected = null;
}

/** An element's own `translate` as the stylesheets set it, in pixels. */
function baseOf(element: Element): [number, number] {
  const value = getComputedStyle(element).translate;
  if (!value || value === 'none') return [0, 0];
  const [x = '0', y = '0'] = value.split(/\s+/);
  return [Number.parseFloat(x) || 0, Number.parseFloat(y) || 0];
}

function move(element: Element, dx: number, dy: number) {
  const entry = moved.get(element) ?? { element, base: baseOf(element), delta: [0, 0] };
  entry.delta = [round(entry.delta[0] + dx), round(entry.delta[1] + dy)];
  moved.set(element, entry);
  (element as HTMLElement | SVGElement).style.translate =
    `${round(entry.base[0] + entry.delta[0])}px ${round(entry.base[1] + entry.delta[1])}px`;
  draw();
}

const round = (value: number) => Math.round(value * 2) / 2;

/** The element under the pointer, the layer looked through. */
function pick(x: number, y: number): Element | null {
  return document.elementsFromPoint(x, y).find((each) => !layer?.contains(each) && !panel?.contains(each)) ?? null;
}

function press(event: PointerEvent) {
  event.preventDefault();
  const under = pick(event.clientX, event.clientY);
  if (under && under !== selected && !selected?.contains(under)) {
    selected = under;
    draw();
  }
  if (!selected) return;
  const target = selected;
  let last = { x: event.clientX, y: event.clientY };
  layer?.setPointerCapture(event.pointerId);
  const drag = (moveEvent: PointerEvent) => {
    const dx = round(moveEvent.clientX - last.x);
    const dy = round(moveEvent.clientY - last.y);
    if (!dx && !dy) return;
    last = { x: last.x + dx, y: last.y + dy };
    move(target, dx, dy);
  };
  const up = () => {
    layer?.removeEventListener('pointermove', drag);
    layer?.removeEventListener('pointerup', up);
  };
  layer?.addEventListener('pointermove', drag);
  layer?.addEventListener('pointerup', up);
}

function nudge(event: KeyboardEvent) {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (selected) selected = null;
    else close();
    draw();
    return;
  }
  if (!selected) return;
  const step = event.shiftKey ? 2 : 0.5;
  const by: Record<string, [number, number]> = {
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
  };
  const delta = by[event.key];
  if (!delta) return;
  event.preventDefault();
  event.stopPropagation();
  move(selected, delta[0], delta[1]);
}

/**
 * What an element draws, in the window's pixels: the opaque part of its SVG, or of the glyph its mask paints in its
 * colour; its box for anything else. A mask or SVG is drawn once, off screen, and its ink found as it loads.
 */
function ink(element: Element): Box {
  const box = element.getBoundingClientRect();
  const whole = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
  let source: string | null = null;
  if (element instanceof SVGSVGElement) {
    const copy = element.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('xmlns', SVG);
    copy.setAttribute('color', 'black');
    copy.setAttribute('width', String(box.width));
    copy.setAttribute('height', String(box.height));
    copy.removeAttribute('style');
    copy.removeAttribute('class');
    source = `data:image/svg+xml;utf8,${encodeURIComponent(copy.outerHTML)}`;
  } else {
    const mask = getComputedStyle(element).maskImage || getComputedStyle(element).webkitMaskImage;
    const url = mask?.match(/^url\("?(.*?)"?\)$/)?.[1];
    if (url) source = url.replace(/\\"/g, '"');
  }
  if (!source || !box.width || !box.height) return whole;
  const key = `${source}|${box.width}x${box.height}`;
  const found = inks.get(key);
  if (found === undefined) measure(key, source, box.width, box.height);
  if (!found || found === 'pending') return whole;
  return {
    left: box.left + found.left,
    top: box.top + found.top,
    right: box.left + found.right,
    bottom: box.top + found.bottom,
  };
}

/** The opaque part of an image drawn at a size (contained and centred, as a mask is), at eight times the pixels. */
function measure(key: string, source: string, width: number, height: number) {
  inks.set(key, 'pending');
  const image = new Image();
  image.onload = () => {
    const scale = 8;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const context = canvas.getContext('2d');
    if (!context) return inks.set(key, null);
    const fit = Math.min(width / (image.naturalWidth || width), height / (image.naturalHeight || height));
    const w = (image.naturalWidth || width) * fit;
    const h = (image.naturalHeight || height) * fit;
    context.drawImage(image, ((width - w) / 2) * scale, ((height - h) / 2) * scale, w * scale, h * scale);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let top = canvas.height;
    let bottom = -1;
    let left = canvas.width;
    let right = -1;
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++)
        if ((data[(y * canvas.width + x) * 4 + 3] ?? 0) > 96) {
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          if (x < left) left = x;
          if (x > right) right = x;
        }
    inks.set(
      key,
      bottom < 0
        ? null
        : { left: left / scale, top: top / scale, right: (right + 1) / scale, bottom: (bottom + 1) / scale },
    );
    draw();
  };
  image.onerror = () => inks.set(key, null);
  image.src = source;
}

/** A readable selector for an element: its classes, and its place among its siblings where its classes are shared. */
function selectorOf(element: Element): string {
  const parts: string[] = [];
  let at: Element | null = element;
  while (at && at !== document.body && parts.length < 4) {
    const classes = [...at.classList].filter((each) => !/^(on|sm|lg)$/.test(each));
    let part = at.tagName.toLowerCase() + classes.map((each) => `.${CSS.escape(each)}`).join('');
    const parent: Element | null = at.parentElement;
    if (parent) {
      const same = [...parent.children].filter((each) => each.matches(part));
      if (same.length > 1) part += `:nth-child(${[...parent.children].indexOf(at) + 1})`;
    }
    parts.unshift(part);
    if (classes.length && document.querySelectorAll(parts.join(' > ')).length === 1) break;
    at = parent;
  }
  return parts.join(' > ');
}

type Traced = { name: string; box: Box; chosen: boolean };

function draw() {
  if (!lines || !panel) return;
  const traced: Traced[] = [];
  for (const each of moved.keys())
    if (each.isConnected && each !== selected) traced.push({ name: selectorOf(each), box: ink(each), chosen: false });
  if (selected?.isConnected) traced.push({ name: selectorOf(selected), box: ink(selected), chosen: true });
  const macButtons =
    lights.shown &&
    document.documentElement.classList.contains('mac-shell') &&
    !document.documentElement.classList.contains('full-screen');
  const lightsBox: Box = {
    left: LIGHTS.x,
    top: lights.top,
    right: LIGHTS.x + 2 * LIGHTS.spacing + lights.size,
    bottom: lights.top + lights.size,
  };
  const all = macButtons ? [{ name: 'macOS buttons', box: lightsBox, chosen: false }, ...traced] : traced;

  const rows = (box: Box) => [box.top, (box.top + box.bottom) / 2, box.bottom];
  const meets = (y: number, own: Traced) =>
    all.some((other) => other !== own && rows(other.box).some((each) => Math.abs(each - y) <= MATCH));
  const width = window.innerWidth;
  const height = window.innerHeight;
  const out: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, colour: string, dash = false) =>
    out.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colour}" stroke-width="0.5" opacity=".85" ${dash ? 'stroke-dasharray="3 3"' : ''}/>`,
    );
  const label = (x: number, y: number, text: string, colour: string) =>
    out.push(
      `<text x="${x}" y="${y}" fill="${colour}" font-size="9" font-family="ui-monospace,Menlo,monospace" paint-order="stroke" stroke="white" stroke-width="2.5">${text}</text>`,
    );

  if (macButtons)
    for (let i = 0; i < 3; i++) {
      const r = lights.size / 2;
      out.push(
        `<circle cx="${LIGHTS.x + i * LIGHTS.spacing + r}" cy="${lights.top + r}" r="${r}" fill="none" stroke="#ff2d55" stroke-width="1"/>`,
      );
    }
  for (const each of all) {
    const own = each.name === 'macOS buttons' ? '#ff2d55' : each.chosen ? '#f24822' : '#0d99ff';
    const names = ['top', 'mid', 'bottom'];
    rows(each.box).forEach((y, i) => {
      const match = meets(y, each);
      const colour = match ? '#14ae5c' : own;
      line(0, y, width, y, colour, i === 1);
      if (match) label(each.box.right + 3, y + 3, `= ${names[i]}`, colour);
    });
    out.push(
      `<rect x="${each.box.left}" y="${each.box.top}" width="${each.box.right - each.box.left}" height="${each.box.bottom - each.box.top}" fill="none" stroke="${own}" stroke-width="1" opacity=".7"/>`,
    );
    if (each.chosen) {
      const centre = (each.box.left + each.box.right) / 2;
      for (const x of [each.box.left, centre, each.box.right]) line(x, 0, x, height, own, x === centre);
    }
  }
  lines.innerHTML = out.join('');

  const chosen = selected && traced.find((each) => each.chosen);
  const offset = selected ? moved.get(selected) : undefined;
  const changes = [...moved.values()].filter((each) => each.element.isConnected && (each.delta[0] || each.delta[1]));
  // Written again only when it changes, and not while one of its fields is being typed in, so a press isn't lost.
  if (document.activeElement && panel.contains(document.activeElement)) return;
  const html = `
    <div style="font-weight:600;margin-bottom:4px">Aligner <span style="opacity:.5;font-weight:400">⌃⌥G to close</span></div>
    ${
      chosen
        ? `<div style="word-break:break-all;color:#f8a28a">${escaped(chosen.name)}</div>
           <div>moved ${offset ? `${offset.delta[0]}, ${offset.delta[1]}` : '0, 0'} px</div>
           <button data-do="parent" style="${buttonStyle}">Pick its parent</button>`
        : '<div style="opacity:.7">Click an element to pick it. Drag it, or nudge it with the arrows (⇧ for 2px). Esc lets go.</div>'
    }
    ${
      all.length
        ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #333;opacity:.85">top · mid · bottom</div>${all
            .map(
              (each) =>
                `<div style="color:${each.name === 'macOS buttons' ? '#ff6b88' : each.chosen ? '#f8a28a' : '#6cc4ff'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${rows(
                  each.box,
                )
                  .map((y) => y.toFixed(2))
                  .join(' · ')} <span style="opacity:.7">${escaped(each.name)}</span></div>`,
            )
            .join('')}`
        : ''
    }
    <div style="margin-top:8px;padding-top:6px;border-top:1px solid #333">macOS buttons
      <label style="margin-left:6px"><input data-do="lights" type="checkbox" ${lights.shown ? 'checked' : ''}/> shown</label></div>
    <div>top <input data-do="top" type="number" step="0.5" value="${lights.top}" style="${inputStyle}"/>
         size <input data-do="size" type="number" step="0.5" value="${lights.size}" style="${inputStyle}"/></div>
    <div style="margin-top:8px;display:flex;gap:6px">
      <button data-do="copy" style="${buttonStyle}" ${changes.length ? '' : 'disabled'}>Copy CSS (${changes.length})</button>
      <button data-do="reset" style="${buttonStyle}" ${changes.length ? '' : 'disabled'}>Reset</button>
    </div>`;
  if (html !== shownPanel) panel.innerHTML = shownPanel = html;
}
let shownPanel = '';

const buttonStyle =
  'margin-top:4px;padding:2px 8px;border-radius:6px;border:1px solid #444;background:#2a2a2e;color:#eee;font:inherit;cursor:pointer';
const inputStyle =
  'width:48px;padding:1px 4px;border-radius:4px;border:1px solid #444;background:#111;color:#eee;font:inherit';
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function fromPanel(event: Event) {
  const target = event.target as HTMLElement;
  const what = target.dataset.do;
  if (!what) return;
  if (event.type === 'input' && target instanceof HTMLInputElement) {
    if (what === 'top') lights.top = Number(target.value) || 0;
    if (what === 'size') lights.size = Number(target.value) || 0;
    if (what === 'lights') lights.shown = target.checked;
    draw();
    return;
  }
  if (event.type !== 'click' || !(target instanceof HTMLButtonElement)) return;
  if (what === 'parent' && selected?.parentElement && selected.parentElement !== document.body)
    selected = selected.parentElement;
  if (what === 'copy') {
    const css = [...moved.values()]
      .filter((each) => each.element.isConnected && (each.delta[0] || each.delta[1]))
      .map(
        (each) =>
          `${selectorOf(each.element)} {\n  translate: ${round(each.base[0] + each.delta[0])}px ${round(each.base[1] + each.delta[1])}px;\n}`,
      )
      .join('\n');
    // Through a field and the edit menu's copy: the page isn't let write the clipboard itself.
    const field = document.createElement('textarea');
    field.value = css;
    panel?.append(field);
    field.select();
    document.execCommand('copy');
    field.remove();
    target.textContent = 'Copied';
    return;
  }
  if (what === 'reset') {
    for (const each of moved.values()) (each.element as HTMLElement | SVGElement).style.translate = '';
    moved.clear();
  }
  target.blur();
  draw();
}
