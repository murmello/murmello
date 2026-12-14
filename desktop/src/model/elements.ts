import type { Picked } from '../utility/pick-element.ts';
import { type Attached, previews } from './attached.ts';
import { createStore } from './store.ts';
import { ui } from './ui.ts';

export interface PickedElement {
  id: string;
  tag: string;
  selector: string;
  html: string;
  text: string;
  address: string;
  width: number;
  height: number;
  picture: string | null;
}

export const elements = createStore<Record<string, PickedElement[]>>({});

export const pictureName = (element: { id: string }) => `element-${element.id}.png`;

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

export const picturesOf = (list: readonly PickedElement[]): Attached[] =>
  list.flatMap((each) => (each.picture ? [{ name: pictureName(each), path: each.picture, image: true }] : []));

export function fenceFor(html: string): string {
  const longest = Math.max(0, ...[...html.matchAll(/`+/g)].map((run) => run[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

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

export function withElements(message: string, list: readonly PickedElement[]): string {
  return [...list.map(blockOf), message.trim()].filter(Boolean).join('\n\n');
}

export interface SentElement extends Omit<PickedElement, 'picture' | 'id'> {
  pictureName: string | null;
}

const BLOCK =
  /^Element picked on (\S+)\nSelector: `(.*)`\nSize: (\d+) × (\d+)(?:, screenshot attached \(([^)\n]+)\))?\n(?:Text: (.*)\n)?(`{3,})html\n([\s\S]*?)\n\7$/gm;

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

function tagFrom(html: string): string | null {
  const open = /^<([a-z][\w-]*)([^>]*)>/i.exec(html);
  if (!open?.[1]) return null;
  const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(open[2] ?? '')?.[1];
  const id = attribute('id');
  const classes = attribute('class')?.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  return `<${open[1].toLowerCase()}${id ? ` id="${id}"` : ''}${classes ? ` class="${classes}"` : ''} />`;
}
