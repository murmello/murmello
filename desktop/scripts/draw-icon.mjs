import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../assets/icon/', import.meta.url));

const round = (value) => Number(value.toFixed(2));

const MARK = { left: 257, top: 287, width: 510, height: 450 };
const GAP = 30;
const TILE = { half: 412, power: 5, points: 720 };

function mark(gap = GAP) {
  const w = round((MARK.width - 2 * gap) / 3);
  const bottom = MARK.top + MARK.height;
  const at = (i) => round(MARK.left + i * (w + gap));
  const bar = `M${at(0)} ${MARK.top}h${w}V${bottom}h${-w}Z`;
  const shoulder = (x) => `M${x} ${MARK.top}a${w} ${w} 0 0 1 ${w} ${w}V${bottom}h${-w}Z`;
  return bar + shoulder(at(1)) + shoulder(at(2));
}

function tile() {
  const along = (value) => 512 + TILE.half * Math.sign(value) * Math.abs(value) ** (2 / TILE.power);
  const points = Array.from({ length: TILE.points }, (_, i) => {
    const t = (i / TILE.points) * Math.PI * 2;
    return `${round(along(Math.cos(t)))} ${round(along(Math.sin(t)))}`;
  });
  return `M${points.join('L')}Z`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><title>Murmello</title>${body}</svg>\n`;

const BLACK = '#111111';
const WHITE = '#ffffff';

const phoneIcon = () => svg(`<rect width="1024" height="1024" fill="${BLACK}"/><path fill="${WHITE}" d="${mark()}"/>`);

function macIcon({ ground = BLACK, ink = WHITE, gap = GAP, scale = 0.8047 } = {}) {
  const centred = `translate(512 512) scale(${scale}) translate(-512 -512)`;
  return svg(`<path fill="${ground}" d="${tile()}"/><path fill="${ink}" transform="${centred}" d="${mark(gap)}"/>`);
}

const flatMark = (ink) => svg(`<path fill="${ink}" d="${mark()}"/>`);

mkdirSync(out, { recursive: true });
const files = {
  'icon-ios.svg': phoneIcon(),
  'icon-mac.svg': macIcon(),
  'icon-mac-light.svg': macIcon({ ground: WHITE, ink: BLACK }),
  'icon-mac-small.svg': macIcon({ gap: 50, scale: 0.95 }),
  'mark-on-dark.svg': flatMark('#ededed'),
  'mark-on-light.svg': flatMark('#1a1b1e'),
};
for (const [name, text] of Object.entries(files)) writeFileSync(`${out}${name}`, text);
