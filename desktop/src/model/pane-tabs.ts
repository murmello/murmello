// Tabs in panes, split side by side or one over the other: the Mac's PaneTabs (Sources/MurmurCore/PaneTabs.swift), for
// the terminal and the preview alike. Pure layout: tabs are names (a shell's session,
// `shell`, `shell-2`…; a preview's key, `web-1`…), never a socket or a frame, so the layout is saved as it is and a
// restored name reattaches to what it named. One pane is focused: where a new tab opens and what a split goes beside.
// Every change answers a new layout; nothing here is changed in place. No page code: the tests import it.

export type Pane = { id: string; tabs: string[]; selected: string | null };
export type Node = { pane: Pane } | { split: string; horizontal: boolean; fraction: number; first: Node; second: Node };
/** Where a tab dropped on a pane goes: into it (`center`), or into a new pane on that side of it. */
export type Edge = 'center' | 'left' | 'right' | 'top' | 'bottom';
export type PaneTabs = { root: Node; focused: string; next: number };

const horizontal = (edge: Edge) => edge === 'left' || edge === 'right';
const leading = (edge: Edge) => edge === 'left' || edge === 'top';

/** The edge a point in a pane falls on: within its outer quarter of a side, that side (the nearer when two), else the
 *  middle. `x` and `y` are fractions of the pane, 0 at its top left. */
export function edgeAt(x: number, y: number): Edge {
  const near = (
    [
      ['left', x],
      ['right', 1 - x],
      ['top', y],
      ['bottom', 1 - y],
    ] as [Edge, number][]
  )
    .filter((each) => each[1] < 0.25)
    .sort((a, b) => a[1] - b[1])[0];
  return near ? near[0] : 'center';
}

export const first = (tab: string): PaneTabs => ({
  root: { pane: { id: 'p1', tabs: [tab], selected: tab } },
  focused: 'p1',
  next: 2,
});

// MARK: reading

export function panes(layout: PaneTabs | Node): Pane[] {
  const node = 'root' in layout ? layout.root : layout;
  return 'pane' in node ? [node.pane] : [...panes(node.first), ...panes(node.second)];
}
export const tabs = (layout: PaneTabs) => panes(layout).flatMap((pane) => pane.tabs);
export const paneOf = (layout: PaneTabs, tab: string) => panes(layout).find((pane) => pane.tabs.includes(tab));
export const focusedPane = (layout: PaneTabs) => panes(layout).find((pane) => pane.id === layout.focused);
/** The first name `prefix`, `prefix-2`, `prefix-3`… none of the tabs has: a new shell's. */
export function nextName(layout: PaneTabs, prefix: string): string {
  const taken = new Set(tabs(layout));
  if (!taken.has(prefix)) return prefix;
  let number = 2;
  while (taken.has(`${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
}
/** A new preview's key: `web-1`, `web-2`…, the first not taken. */
export function nextNumbered(layout: PaneTabs, prefix: string): string {
  const taken = new Set(tabs(layout));
  let number = 1;
  while (taken.has(`${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
}

/** Each pane's place, as fractions of the whole (0 to 1), and each split's rule: what the page lays out. */
export type Placed = {
  panes: { pane: Pane; x: number; y: number; w: number; h: number }[];
  rules: { split: string; horizontal: boolean; x: number; y: number; w: number; h: number; at: number }[];
};
export function place(layout: PaneTabs): Placed {
  const out: Placed = { panes: [], rules: [] };
  const walk = (node: Node, x: number, y: number, w: number, h: number) => {
    if ('pane' in node) {
      out.panes.push({ pane: node.pane, x, y, w, h });
      return;
    }
    if (node.horizontal) {
      const at = w * node.fraction;
      walk(node.first, x, y, at, h);
      walk(node.second, x + at, y, w - at, h);
      out.rules.push({ split: node.split, horizontal: true, x, y, w, h, at: x + at });
    } else {
      const at = h * node.fraction;
      walk(node.first, x, y, w, at);
      walk(node.second, x, y + at, w, h - at);
      out.rules.push({ split: node.split, horizontal: false, x, y, w, h, at: y + at });
    }
  };
  walk(layout.root, 0, 0, 1, 1);
  return out;
}

// MARK: changing

const updating = (node: Node, id: string, change: (pane: Pane) => Pane): Node =>
  'pane' in node
    ? node.pane.id === id
      ? { pane: change(node.pane) }
      : node
    : { ...node, first: updating(node.first, id, change), second: updating(node.second, id, change) };
const inserting = (node: Node, added: Pane, beside: string, edge: Edge, split: string): Node => {
  if ('pane' in node) {
    if (node.pane.id !== beside) return node;
    return {
      split,
      horizontal: horizontal(edge),
      fraction: 0.5,
      first: leading(edge) ? { pane: added } : node,
      second: leading(edge) ? node : { pane: added },
    };
  }
  return {
    ...node,
    first: inserting(node.first, added, beside, edge, split),
    second: inserting(node.second, added, beside, edge, split),
  };
};
const removing = (node: Node, id: string): Node | null => {
  if ('pane' in node) return node.pane.id === id ? null : node;
  const left = removing(node.first, id),
    right = removing(node.second, id);
  return left && right ? { ...node, first: left, second: right } : (left ?? right);
};
const resizing = (node: Node, split: string, value: number): Node =>
  'pane' in node
    ? node
    : {
        ...node,
        fraction: node.split === split ? value : node.fraction,
        first: resizing(node.first, split, value),
        second: resizing(node.second, split, value),
      };

/** A tab clicked: in front of its pane, and its pane focused. */
export function select(layout: PaneTabs, tab: string): PaneTabs {
  const pane = paneOf(layout, tab);
  return pane
    ? { ...layout, root: updating(layout.root, pane.id, (each) => ({ ...each, selected: tab })), focused: pane.id }
    : layout;
}
export const focus = (layout: PaneTabs, pane: string): PaneTabs =>
  panes(layout).some((each) => each.id === pane) ? { ...layout, focused: pane } : layout;

/** A new tab at the end of the focused pane, in front. */
export function add(layout: PaneTabs, tab: string): PaneTabs {
  if (tabs(layout).includes(tab)) return select(layout, tab);
  return {
    ...layout,
    root: updating(layout.root, layout.focused, (pane) => ({ ...pane, tabs: [...pane.tabs, tab], selected: tab })),
  };
}

/** A new tab in a pane of its own beside the focused one (`edge` of it), focused. */
export function split(layout: PaneTabs, tab: string, edge: Edge = 'right'): PaneTabs {
  if (tabs(layout).includes(tab)) return layout;
  const pane: Pane = { id: `p${layout.next}`, tabs: [tab], selected: tab };
  return {
    root: inserting(layout.root, pane, layout.focused, edge === 'center' ? 'right' : edge, `s${layout.next + 1}`),
    focused: pane.id,
    next: layout.next + 2,
  };
}

/** Takes a tab out of its pane: the next one comes to the front, or the one before; an emptied pane goes and its
 *  split's other side takes its place (the last pane stays, empty). */
function remove(layout: PaneTabs, tab: string): PaneTabs {
  const pane = paneOf(layout, tab);
  if (!pane) return layout;
  if (pane.tabs.length === 1) {
    const rest = removing(layout.root, pane.id);
    if (!rest) return { ...layout, root: { pane: { id: pane.id, tabs: [], selected: null } } };
    return {
      ...layout,
      root: rest,
      focused: layout.focused === pane.id ? (panes(rest)[0]?.id ?? layout.focused) : layout.focused,
    };
  }
  return {
    ...layout,
    root: updating(layout.root, pane.id, (each) => {
      const index = each.tabs.indexOf(tab),
        left = each.tabs.filter((name) => name !== tab);
      return {
        ...each,
        tabs: left,
        selected: each.selected === tab ? left[Math.min(index, left.length - 1)]! : each.selected,
      };
    }),
  };
}

/** A tab dropped on `target`: into it at `center`, else into a new pane on that side. Its old pane closes when it
 *  empties. Dropping the only tab of a pane on that pane's own edge changes nothing. */
export function move(layout: PaneTabs, tab: string, target: string, edge: Edge): PaneTabs {
  const source = paneOf(layout, tab);
  if (!source || !panes(layout).some((pane) => pane.id === target)) return layout;
  if (source.id === target && (edge === 'center' || source.tabs.length === 1)) return select(layout, tab);
  const without = remove(layout, tab);
  if (edge === 'center' && panes(without).some((pane) => pane.id === target)) {
    return {
      ...without,
      root: updating(without.root, target, (pane) => ({ ...pane, tabs: [...pane.tabs, tab], selected: tab })),
      focused: target,
    };
  }
  const pane: Pane = { id: `p${without.next}`, tabs: [tab], selected: tab };
  const beside = panes(without).some((each) => each.id === target) ? target : (panes(without)[0]?.id ?? target);
  return {
    root: inserting(without.root, pane, beside, edge === 'center' ? 'right' : edge, `s${without.next + 1}`),
    focused: pane.id,
    next: without.next + 2,
  };
}

/** Closes a tab. Null when it was the last one: the caller decides what is left (a new one). */
export function close(layout: PaneTabs, tab: string): PaneTabs | null {
  const all = tabs(layout);
  if (!all.includes(tab)) return layout;
  return all.length > 1 ? remove(layout, tab) : null;
}

export const resize = (layout: PaneTabs, splitId: string, fraction: number): PaneTabs => ({
  ...layout,
  root: resizing(layout.root, splitId, Math.min(0.85, Math.max(0.15, fraction))),
});

// MARK: keeping

/** A layout as it was saved, when it still reads as one: every pane with an id and its tabs, a selected tab it holds,
 *  no tab twice, a focused pane that exists. Anything else is no layout, never a failure. */
export function restore(saved: unknown, named: RegExp): PaneTabs | null {
  if (typeof saved !== 'object' || saved === null) return null;
  const { root, focused, next } = saved as Record<string, unknown>;
  const seen = new Set<string>(),
    ids = new Set<string>();
  const read = (value: unknown, depth: number): Node | null => {
    if (typeof value !== 'object' || value === null || depth > 8) return null;
    const node = value as Record<string, unknown>;
    if (typeof node.pane === 'object' && node.pane !== null) {
      const pane = node.pane as Record<string, unknown>;
      if (
        typeof pane.id !== 'string' ||
        !/^p\d{1,6}$/.test(pane.id) ||
        ids.has(pane.id) ||
        !Array.isArray(pane.tabs) ||
        !pane.tabs.length
      )
        return null;
      for (const tab of pane.tabs) {
        if (typeof tab !== 'string' || !named.test(tab) || seen.has(tab)) return null;
        seen.add(tab);
      }
      ids.add(pane.id);
      const tabsOf = pane.tabs as string[];
      return {
        pane: {
          id: pane.id,
          tabs: [...tabsOf],
          selected: typeof pane.selected === 'string' && tabsOf.includes(pane.selected) ? pane.selected : tabsOf[0]!,
        },
      };
    }
    if (
      typeof node.split !== 'string' ||
      !/^s\d{1,6}$/.test(node.split) ||
      ids.has(node.split) ||
      typeof node.horizontal !== 'boolean' ||
      typeof node.fraction !== 'number'
    )
      return null;
    ids.add(node.split);
    const a = read(node.first, depth + 1),
      b = read(node.second, depth + 1);
    return a && b
      ? {
          split: node.split,
          horizontal: node.horizontal,
          fraction: Math.min(0.85, Math.max(0.15, node.fraction)),
          first: a,
          second: b,
        }
      : null;
  };
  const tree = read(root, 0);
  if (!tree || seen.size > 24) return null;
  const numbers = [...ids].map((id) => Number(id.slice(1)));
  const least = Math.max(...numbers) + 1;
  return {
    root: tree,
    focused:
      typeof focused === 'string' && panes(tree).some((pane) => pane.id === focused) ? focused : panes(tree)[0]!.id,
    next: typeof next === 'number' && Number.isInteger(next) && next >= least && next < 1e6 ? next : least,
  };
}

// MARK: words (the Mac's PaneTabsWords)

export const words = {
  newTerminal: 'New terminal',
  newPreview: 'New preview',
  openInSplit: 'Open in split',
  closeTab: 'Close',
};
/** A terminal tab's title: "Terminal", "Terminal 2"…, from its session's name. */
export function terminalTitle(name: string): string {
  const number = /-(\d+)$/.exec(name);
  return number ? `Terminal ${Number(number[1])}` : 'Terminal';
}
/** A preview tab's title: its address without the scheme, else "New preview". */
export const previewTitle = (address: string | undefined) =>
  address ? address.replace(/^https?:\/\//, '') : 'New preview';
