// Draws Murmello's mark and its app icons as SVG, into assets/icon.
//
// The mark is three agents' heads on a diagonal, front to back, each smaller than the one before: a light one that
// faces you, the accent's one behind it, a dark one behind that. A head is the curve |x|^n + |y|^n = 1 at n = 4.4. A
// head behind is cut by the one in front grown by the gap, so the gap between two heads runs parallel to the front
// one, as the gap between two islands does. Only the front head has eyes: two pills, cut through to the ground.
//
// The pictures the apps carry are these files drawn by a browser at the size named:
//   icon-mac.svg        -> icon.png (1024) and the 64 to 1024 sizes of icon.icns
//   icon-mac-small.svg  -> the 16 and 32 sizes of icon.icns, where the mark is larger, its gap wider, its eyes bigger
//   icon-ios.svg        -> the iPhone app's icon, with no alpha; icon-ios-tinted.svg its tinted appearance

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../assets/icon/', import.meta.url));

const round = (value) => Number(value.toFixed(2));

/** Points of the superellipse of half-size `a` and exponent `n` about (cx, cy): dense, and in drawing order. */
function superellipse(cx, cy, a, n, count = 4000) {
  const points = [];
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    points.push([cx + a * Math.sign(c) * Math.abs(c) ** (2 / n), cy + a * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  return points;
}

/** The curve `gap` outside a closed convex one about (cx, cy): each point moved along its outward normal. */
function grown(points, gap, cx, cy) {
  const n = points.length;
  return points.map(([x, y], i) => {
    const [ax, ay] = points[(i - 1 + n) % n];
    const [bx, by] = points[(i + 1) % n];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    let nx = (by - ay) / length;
    let ny = -(bx - ax) / length;
    if (nx * (x - cx) + ny * (y - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    return [x + nx * gap, y + ny * gap];
  });
}

/** `count` points evenly spaced along a closed curve. */
function resample(points, count) {
  const n = points.length;
  const lengths = [0];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % n];
    lengths.push(lengths[i] + Math.hypot(bx - ax, by - ay));
  }
  const result = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * lengths[n];
    while (lengths[j + 1] < target) j++;
    const along = (target - lengths[j]) / (lengths[j + 1] - lengths[j] || 1);
    const [ax, ay] = points[j];
    const [bx, by] = points[(j + 1) % n];
    result.push([ax + (bx - ax) * along, ay + (by - ay) * along]);
  }
  return result;
}

/** A closed path of cubic curves through the points. */
function pathThrough(points) {
  const n = points.length;
  let d = `M${round(points[0][0])} ${round(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p2[0])} ${round(p2[1])}`;
  }
  return `${d}Z`;
}

/** A head's exponent, and the exponent of the tile a Mac icon sits on. */
const HEAD = 4.4;
const TILE = 5;

/** The superellipse as a path, or the curve `gap` outside it. */
function curve({ cx, cy, a }, gap = 0, n = HEAD) {
  const dense = superellipse(cx, cy, a, n);
  return pathThrough(resample(gap ? grown(dense, gap, cx, cy) : dense, 96));
}

/** The three heads on a 1024 canvas, front to back, and the gap between them. */
const FRONT = { cx: 596, cy: 428, a: 262 };
const MID = { cx: 444, cy: 580, a: 215 };
const BACK = { cx: 336, cy: 688, a: 173 };
const GAP = 30;

/** An eye, in parts of its head's half-size: its width and height, how far from the middle, how far below it. */
const EYE = { w: 0.25, h: 0.46, apart: 0.28, below: 0.08 };

/** The front head's two eyes as one path, each `scale` times its size about its own place. */
function eyes(scale = 1) {
  const { cx, cy, a } = FRONT;
  const w = EYE.w * a * scale;
  const h = EYE.h * a * scale;
  const r = w / 2;
  const y = cy + EYE.below * a - h / 2;
  return [-1, 1]
    .map((side) => {
      const x = cx + side * EYE.apart * a - r;
      return `M${round(x)} ${round(y + r)}a${round(r)} ${round(r)} 0 0 1 ${round(w)} 0v${round(h - w)}a${round(r)} ${round(r)} 0 0 1 ${round(-w)} 0Z`;
    })
    .join('');
}

/** A rectangle wider than any canvas: with a shape inside it and the even-odd rule, everything but the shape. */
const EVERYWHERE = 'M-2000 -2000H4000V4000H-2000Z';

/** The mark. `paint` fills its three heads; `id` keeps one drawing's ids apart from another's on the same page. */
function mark({ id, paint, gap = GAP, eyeScale = 1 }) {
  return `<defs>
<clipPath id="${id}-past-mid"><path clip-rule="evenodd" d="${EVERYWHERE}${curve(MID, gap)}"/></clipPath>
<clipPath id="${id}-past-front"><path clip-rule="evenodd" d="${EVERYWHERE}${curve(FRONT, gap)}"/></clipPath>
</defs>
<path clip-path="url(#${id}-past-mid)" fill="${paint.back}" d="${curve(BACK)}"/>
<path clip-path="url(#${id}-past-front)" fill="${paint.mid}" d="${curve(MID)}"/>
<path fill-rule="evenodd" fill="${paint.front}" d="${curve(FRONT)}${eyes(eyeScale)}"/>`;
}

const gradient = (id, [from, to], x2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;

/** An icon's colours: each head lit from the top left, the ground from the top. */
const LIT = {
  ground: ['#1b1b1b', '#0a0a0a'],
  front: ['#ffffff', '#e2e2e2'],
  mid: ['#f47d50', '#d9532d'],
  back: ['#3e3e3e', '#292929'],
};
/** The tinted appearance is read for its brightness alone, so the heads step down in grey. */
const TINTED = { ...LIT, mid: ['#8f8f8f', '#747474'], back: ['#3a3a3a', '#2a2a2a'] };

/** What an icon holds: its definitions, its ground, and the mark on it. */
function scene(id, look, options) {
  return {
    defs:
      gradient(`${id}-front`, look.front) +
      gradient(`${id}-mid`, look.mid) +
      gradient(`${id}-back`, look.back) +
      gradient(`${id}-ground`, look.ground, 0),
    ground: `<rect width="1024" height="1024" fill="url(#${id}-ground)"/>`,
    mark: mark({
      id,
      paint: { front: `url(#${id}-front)`, mid: `url(#${id}-mid)`, back: `url(#${id}-back)` },
      ...options,
    }),
  };
}

/** A drawing whole, with the name a reader of the screen is told in its place. */
const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><title>Murmello</title>${body}</svg>\n`;

/** The iPhone's icon fills its square; the system cuts the corners. */
function phoneIcon(look) {
  const { defs, ground, mark: drawn } = scene('icon', look, {});
  return svg(`<defs>${defs}</defs>${ground}${drawn}`);
}

/** The Mac's icon carries its own tile, 824 wide on the 1024 canvas, and the shadow a Mac icon stands on. `zoom` grows
 *  the mark inside the tile. */
function macIcon({ gap = GAP, zoom = 1, eyeScale = 1 } = {}) {
  const { defs, ground, mark: drawn } = scene('icon', LIT, { gap, eyeScale });
  const tile = curve({ cx: 512, cy: 512, a: 412 }, 0, TILE);
  const about = (scale, body) => `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${body}</g>`;
  return svg(`<defs>${defs}
<clipPath id="icon-tile"><path d="${tile}"/></clipPath>
<filter id="icon-shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="12"/><feComponentTransfer><feFuncA type="linear" slope="0.38"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<linearGradient id="icon-edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.03"/><stop offset="1" stop-color="#fff" stop-opacity="0.05"/></linearGradient>
</defs>
<g filter="url(#icon-shadow)"><g clip-path="url(#icon-tile)">${about(0.8047, ground + about(zoom, drawn))}</g></g>
<path d="${tile}" fill="none" stroke="url(#icon-edge)" stroke-width="2.5"/>`);
}

/** The mark alone and flat, for a page: on the dark ground and on the light one. */
const ON_DARK = { front: '#ededed', mid: '#e0603a', back: '#3d3d3d' };
const ON_LIGHT = { front: '#1a1b1e', mid: '#e0603a', back: '#c4c5c9' };

mkdirSync(out, { recursive: true });
const files = {
  'icon-ios.svg': phoneIcon(LIT),
  'icon-ios-tinted.svg': phoneIcon(TINTED),
  'icon-mac.svg': macIcon(),
  'icon-mac-small.svg': macIcon({ gap: 46, zoom: 1.1, eyeScale: 1.18 }),
  'mark-on-dark.svg': svg(mark({ id: 'mark', paint: ON_DARK })),
  'mark-on-light.svg': svg(mark({ id: 'mark', paint: ON_LIGHT })),
};
for (const [name, text] of Object.entries(files)) writeFileSync(`${out}${name}`, text);
