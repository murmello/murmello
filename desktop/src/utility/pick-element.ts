/** An element picked on a Web tab's page, for the person to point the agent at it. */
export interface Picked {
  /** Its opening tag, shortened to its id and first classes and closed at once: `<span class="V9tjod" />`. */
  tag: string;
  /** A CSS selector that finds it: from the nearest ancestor with an id of its own, else from the page's top. */
  selector: string;
  /** Its HTML; only its opening tag, then an ellipsis, when all of it is long. */
  html: string;
  /** Its text, its spaces folded, cut short. */
  text: string;
  /** Where it is, in CSS pixels from the top left of all of the page: for a screenshot of it alone. */
  part: { x: number; y: number; width: number; height: number };
}

/** The pointer the page shows while picking, put on it by the browser so no page's own rules refuse it. */
export const PICKING_CURSOR = '*, *::before, *::after { cursor: crosshair !important; }';

/**
 * Run in the page, as its own scripts are: the element under the pointer is outlined and named (its tag, id, first
 * classes and size) until one is clicked, which is answered, or Escape is pressed, which answers null. The page's own
 * presses are held back meanwhile, so a click picks and never follows a link. Drawn with styles set one by one, which a
 * page's content rules allow. Picking again ends a picking still going (`__murmelloStopPicking`). The answer comes once
 * the outline is gone from the screen, so a screenshot taken then doesn't show it.
 */
export const PICK_SCRIPT = `(() => new Promise((resolve) => {
  const was = window.__murmelloStopPicking;
  if (typeof was === 'function') was();
  const doc = document;
  const root = doc.documentElement;
  const BLUE = '#3f7bff';
  const made = (styles) => {
    const node = doc.createElement('div');
    node.style.all = 'initial';
    Object.assign(node.style, { position: 'fixed', zIndex: '2147483647', pointerEvents: 'none', display: 'none' }, styles);
    return node;
  };
  const box = made({ boxSizing: 'border-box', border: '1.5px solid ' + BLUE, background: 'rgba(63,123,255,0.12)', borderRadius: '3px' });
  const tag = made({
    font: '500 11px/1 -apple-system, BlinkMacSystemFont, system-ui, sans-serif', color: '#fff', background: BLUE,
    padding: '4px 6px', borderRadius: '4px', whiteSpace: 'nowrap', maxWidth: '60vw', overflow: 'hidden',
    textOverflow: 'ellipsis',
  });
  let target = null;
  const nameOf = (node) => {
    let words = node.tagName.toLowerCase();
    if (node.id) words += '#' + node.id;
    const classes = typeof node.className === 'string' ? node.className.trim().split(/\\s+/).filter(Boolean) : [];
    for (const each of classes.slice(0, 2)) words += '.' + each;
    return words;
  };
  const tagOf = (node) => {
    let words = '<' + node.tagName.toLowerCase();
    if (node.id) words += ' id="' + node.id + '"';
    const classes = typeof node.className === 'string' ? node.className.trim().split(/\\s+/).filter(Boolean) : [];
    if (classes.length) words += ' class="' + classes.slice(0, 3).join(' ') + '"';
    return words + ' />';
  };
  const selectorOf = (node) => {
    const parts = [];
    for (let at = node; at && at !== root && parts.length < 12; at = at.parentElement) {
      const name = at.tagName.toLowerCase();
      if (at.id && doc.querySelectorAll('#' + CSS.escape(at.id)).length === 1) {
        parts.unshift('#' + CSS.escape(at.id));
        return parts.join(' > ');
      }
      const parent = at.parentElement;
      const same = parent ? Array.from(parent.children).filter((each) => each.tagName === at.tagName) : [];
      parts.unshift(same.length > 1 ? name + ':nth-of-type(' + (same.indexOf(at) + 1) + ')' : name);
    }
    return parts.join(' > ');
  };
  const place = () => {
    if (!target || !target.isConnected) {
      box.style.display = 'none';
      tag.style.display = 'none';
      return;
    }
    const r = target.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    tag.textContent = nameOf(target) + '  ' + Math.round(r.width) + ' × ' + Math.round(r.height);
    tag.style.display = 'block';
    tag.style.left = Math.max(4, Math.min(r.left, innerWidth - tag.offsetWidth - 4)) + 'px';
    tag.style.top = (r.top - 24 >= 4 ? r.top - 24 : Math.min(r.bottom + 4, innerHeight - 24)) + 'px';
  };
  const under = (event) => {
    const found = doc.elementFromPoint(event.clientX, event.clientY);
    return found && found !== box && found !== tag ? found : null;
  };
  const move = (event) => {
    const found = under(event);
    if (found === target) return;
    target = found;
    place();
  };
  const hold = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };
  const press = (event) => {
    hold(event);
    const found = under(event) || target;
    if (found) finish(found);
  };
  const key = (event) => {
    if (event.key !== 'Escape') return;
    hold(event);
    finish(null);
  };
  const listening = [
    ['mousemove', move], ['pointerdown', hold], ['mousedown', hold], ['pointerup', hold], ['mouseup', hold],
    ['click', press], ['dblclick', hold], ['auxclick', hold], ['contextmenu', hold], ['keydown', key],
    ['scroll', place], ['resize', place],
  ];
  const finish = (node) => {
    for (const [type, listener] of listening) window.removeEventListener(type, listener, true);
    box.remove();
    tag.remove();
    if (window.__murmelloStopPicking === stop) delete window.__murmelloStopPicking;
    if (!node) return resolve(null);
    const r = node.getBoundingClientRect();
    const html = node.outerHTML || '';
    const picked = {
      tag: tagOf(node),
      selector: selectorOf(node),
      html: html.length <= 2000 ? html : html.slice(0, html.indexOf('>') + 1) + '…',
      text: (node.innerText || node.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 300),
      part: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height },
    };
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(picked)));
  };
  const stop = () => finish(null);
  window.__murmelloStopPicking = stop;
  root.append(box, tag);
  for (const [type, listener] of listening) window.addEventListener(type, listener, true);
}))()`;

/** What the page answered, if it is a picked element: the page's own scripts could have changed what it answers. */
export function pickedFrom(value: unknown): Picked | null {
  const said = (value ?? {}) as Record<string, unknown>;
  const part = (said.part ?? {}) as Record<string, unknown>;
  const numbers = [part.x, part.y, part.width, part.height];
  const words = [said.tag, said.selector, said.html, said.text];
  if (!words.every((each) => typeof each === 'string')) return null;
  if (!numbers.every((each) => typeof each === 'number' && Number.isFinite(each))) return null;
  const [x, y, width, height] = numbers as number[];
  return {
    tag: (said.tag as string).slice(0, 200),
    selector: (said.selector as string).slice(0, 600),
    html: (said.html as string).slice(0, 2001),
    text: (said.text as string).slice(0, 300),
    part: { x: x!, y: y!, width: width!, height: height! },
  };
}
