import type { Picked } from '../utility/pick-element.ts';
import { type Attached, previews } from './attached.ts';
import { createStore } from './store.ts';
import { ui } from './ui.ts';

/** An element picked on a Web tab's page, to point the agent at it: what the page said of it, where, and a screenshot
 *  of it alone once one is taken. */
export interface PickedElement {
  id: string;
  /** Its opening tag, shortened: `<span class="V9tjod" />`. */
  tag: string;
  selector: string;
  html: string;
  text: string;
  /** The page's address, as the Web tab's bar says it. */
  address: string;
  width: number;
  height: number;
  /** Its screenshot, as attached to go with the message: where the engine put it. Null until it is, or if it can't be. */
  picture: string | null;
}

/** The elements waiting in each agent's reply box, by agent, the first picked first. They go with the next message. */
export const elements = createStore<Record<string, PickedElement[]>>({});

/** The name an element's screenshot is attached as: the message names it, so the element is shown with it once sent. */
export const pictureName = (element: { id: string }) => `element-${element.id}.png`;

/** Puts an element picked in an agent's reply box, and the box takes the keyboard. Its screenshot follows
 *  (`withPicture`). */
export function addElement(agent: string, picked: Picked, address: string): PickedElement {
  const element: PickedElement = {
    id: Math.random().toString(36).slice(2, 8),
    tag: picked.tag,
    selector: picked.selector,
    html: picked.html,
    text: picked.text,
    address,
    width: Math.round(picked.part.width),
    height: Math.round(picked.part.height),
    picture: null,
  };
  elements.set((all) => ({ ...all, [agent]: [...(all[agent] ?? []), element] }));
  ui.set((state) => ({ ...state, replyAsked: state.replyAsked + 1 }));
  return element;
}

/** An element's screenshot, attached: it goes with the element, and shows in this window from the picture itself. */
export function withPicture(agent: string, id: string, path: string, picture: Blob): void {
  previews.set((all) => ({ ...all, [path]: { kind: 'picture', url: URL.createObjectURL(picture) } }));
  elements.set((all) => ({
    ...all,
    [agent]: (all[agent] ?? []).map((each) => (each.id === id ? { ...each, picture: path } : each)),
  }));
}

export const removeElement = (agent: string, id: string) =>
  elements.set((all) => ({ ...all, [agent]: (all[agent] ?? []).filter((each) => each.id !== id) }));

export const clearElements = (agent: string) =>
  elements.set((all) => (all[agent]?.length ? { ...all, [agent]: [] } : all));

/** The screenshots of the elements, as attachments of the message. */
export const picturesOf = (list: readonly PickedElement[]): Attached[] =>
  list.flatMap((each) => (each.picture ? [{ name: pictureName(each), path: each.picture, image: true }] : []));

/** A fence for `html` longer than any run of backticks in it, so nothing in it ends it. */
export function fenceFor(html: string): string {
  const longest = Math.max(0, ...[...html.matchAll(/`+/g)].map((run) => run[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/** An element as the agent reads it, before the message's words: where it is, its size, its text and its HTML, and
 *  the name its screenshot is attached as. */
function blockOf(element: PickedElement): string {
  const fence = fenceFor(element.html);
  const size = `${element.width} × ${element.height}${element.picture ? `, screenshot attached (${pictureName(element)})` : ''}`;
  return [
    `Element picked on ${element.address}`,
    `Selector: \`${element.selector}\``,
    `Size: ${size}`,
    ...(element.text ? [`Text: ${element.text}`] : []),
    `${fence}html`,
    element.html,
    fence,
  ].join('\n');
}

/** A message with the elements picked for it before its words. */
export function withElements(message: string, list: readonly PickedElement[]): string {
  return [...list.map(blockOf), message.trim()].filter(Boolean).join('\n\n');
}

/** An element read back from a message sent: what the message said of it, and its screenshot's name if it had one. */
export interface SentElement extends Omit<PickedElement, 'picture' | 'id'> {
  pictureName: string | null;
}

const BLOCK =
  /^Element picked on (\S+)\nSelector: `(.*)`\nSize: (\d+) × (\d+)(?:, screenshot attached \(([^)\n]+)\))?\n(?:Text: (.*)\n)?(`{3,})html\n([\s\S]*?)\n\7$/gm;

/** A message's words and the elements picked for it, read back from what was sent (`withElements`). */
export function splitElements(text: string): { text: string; elements: SentElement[] } {
  const found: SentElement[] = [];
  const rest = text.replace(
    BLOCK,
    (
      _: string,
      address: string,
      selector: string,
      width: string,
      height: string,
      name: string | undefined,
      words: string | undefined,
      _fence: string,
      html: string,
    ) => {
      found.push({
        tag: tagFrom(html) ?? '<element />',
        selector,
        html,
        text: words ?? '',
        address,
        width: Number(width),
        height: Number(height),
        pictureName: name ?? null,
      });
      return '';
    },
  );
  return { text: rest.trim(), elements: found };
}

/** An element's opening tag shortened as the page shortens it (`<span class="V9tjod" />`), from its HTML. */
function tagFrom(html: string): string | null {
  const open = /^<([a-z][\w-]*)([^>]*)>/i.exec(html);
  if (!open?.[1]) return null;
  const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(open[2] ?? '')?.[1];
  const id = attribute('id');
  const classes = attribute('class')?.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  return `<${open[1].toLowerCase()}${id ? ` id="${id}"` : ''}${classes ? ` class="${classes}"` : ''} />`;
}
