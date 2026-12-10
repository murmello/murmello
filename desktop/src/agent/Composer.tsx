import {
  type ClipboardEvent,
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { cx, Icon, IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { shell } from '../lib/shell.ts';
import { toast } from '../lib/toast.tsx';
import { askAside } from '../model/asides.ts';
import {
  type Attached,
  askThumbnail,
  attach,
  attached,
  clearAttached,
  detach,
  previews,
  withAttachments,
} from '../model/attached.ts';
import { commandOf, conversationMarkdown, EXTRA_USAGE, named, narrowed } from '../model/commands.ts';
import {
  clearElements,
  elements,
  type PickedElement,
  picturesOf,
  removeElement,
  withElements,
} from '../model/elements.ts';
import { clearQuotes, type Quote, quotes, removeQuote, withQuotes } from '../model/quotes.ts';
import { useStore } from '../model/store.ts';
import type { Agent, FileMatch, TerminalInfo } from '../model/types.ts';
import { openCommand, setDraft, ui } from '../model/ui.ts';
import { type WebPageOpen, webPages } from '../model/web-pages.ts';
import { useSource, useWorld } from '../world.tsx';
import { ContextMeter } from './ContextMeter.tsx';
import { DevServers } from './DevServers.tsx';
import { DictateButton, Dictated, useDictation } from './Dictate.tsx';
import { ElementChip } from './ElementChip.tsx';
import { ModelMenu } from './ModelMenu.tsx';
import { ProfileSignInLine } from './ProfileSignIn.tsx';
import { useCommands, useModels } from './useCommands.ts';

/** The most files listed under `@`; every command that matches is listed under `/`, the list scrolling. */
const LISTED = 8;
const space = (character: string | undefined) => character === ' ' || character === '\n' || character === '\t';

/** What `@` is looking up: the text after the last `@` that starts a word, while nothing typed since is a space. */
export function mentionTyped(draft: string): string | null {
  const at = draft.lastIndexOf('@');
  if (at < 0 || (at > 0 && !space(draft[at - 1]))) return null;
  const typed = draft.slice(at + 1);
  return typed.length && ![...typed].some(space) ? typed : null;
}

/** What `@` is looking up among the shells: as for files, and also nothing yet, the `@` alone. */
export function shellTyped(draft: string): string | null {
  return mentionTyped(draft) ?? (/(^|\s)@$/.test(draft) ? '' : null);
}

/** The draft with a path in place of what was typed after its `@`, and a space for the next word. */
export function withMention(draft: string, path: string): string {
  return shellTyped(draft) === null ? draft : `${draft.slice(0, draft.lastIndexOf('@'))}@${path} `;
}

/** A message that mentions shells beside the agent (`@shell`, `@shell-2`) says so after it, for the agent to read them
 *  with its tools for shells: the person's words alone don't say a terminal is meant. */
export function withShells(message: string, shells: readonly TerminalInfo[]): string {
  const named = shells.filter((each) => new RegExp(`(^|\\s)@${each.id}(?![\\w-])`).test(message));
  if (!named.length) return message;
  const list = named.map((each) => `@${each.id}`).join(', ');
  const which =
    named.length === 1
      ? `${list} is a terminal beside you: read what it shows with read_shell, or the commands run in it with read_shell_commands`
      : `${list} are terminals beside you: read what they show with read_shell, or the commands run in them with read_shell_commands`;
  return `${message}\n\n(${which}.)`;
}

/** The draft in pieces, each said to be marked or not: a command it starts with (`/` and a name, a path's further `/`
 *  ruling it out, as the coding agent's commands are listed only once it has started) and every `@` mention (a file, a
 *  folder or a shell). */
export function markedPieces(draft: string): { text: string; mark: boolean }[] {
  const pieces: { text: string; mark: boolean }[] = [];
  let rest = draft;
  const command = /^\/[A-Za-z][\w:.-]*(?=\s|$)/.exec(rest);
  if (command) {
    pieces.push({ text: command[0], mark: true });
    rest = rest.slice(command[0].length);
  }
  let at = 0;
  for (const found of rest.matchAll(/(^|\s)(@[^\s@]+)/g)) {
    const start = (found.index ?? 0) + found[1]!.length;
    if (start > at) pieces.push({ text: rest.slice(at, start), mark: false });
    pieces.push({ text: found[2]!, mark: true });
    at = start + found[2]!.length;
  }
  if (at < rest.length) pieces.push({ text: rest.slice(at), mark: false });
  return pieces;
}

/** The draft drawn over the box, line for line, with its command and mentions in colour: a box draws its text in one
 *  colour, so its own is clear while this shows (the caret, the selection and the typing stay its own). */
function Marked({
  pieces,
  field,
}: {
  pieces: { text: string; mark: boolean }[];
  field: RefObject<HTMLTextAreaElement | null>;
}) {
  const over = useRef<HTMLDivElement>(null);
  // Laid exactly over the field's text: beside the field's scrollbar where it shows one, and scrolled as it is.
  useLayoutEffect(() => {
    const box = field.current;
    const drawn = over.current;
    if (!box || !drawn) return;
    const fit = () => {
      drawn.style.right = `${box.offsetWidth - box.clientWidth}px`;
      drawn.scrollTop = box.scrollTop;
    };
    fit();
    box.addEventListener('scroll', fit);
    return () => box.removeEventListener('scroll', fit);
  });
  return (
    <div className="dictated marked" ref={over} aria-hidden="true">
      {pieces.map((piece, place) =>
        piece.mark ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the draft's pieces in order: a piece's place is what it is
          <span className="mark" key={place}>
            {piece.text}
          </span>
        ) : (
          piece.text
        ),
      )}
      {/* A last line that is empty is a line all the same, as it is in the field. */}
      {'\u200b'}
    </div>
  );
}

/** The Web pages a message mentions (`@web`, `@web-2`). */
export const pagesNamed = (message: string, pages: readonly WebPageOpen[]) =>
  pages.filter((each) => new RegExp(`(^|\\s)@${each.tab}(?![\\w-])`).test(message));

/** A message that mentions Web pages says after it which page each is, and that a screenshot of it goes with it
 *  (`shot`), or that none could be taken. */
export function withPages(message: string, named: readonly { page: WebPageOpen; shot: boolean }[]): string {
  if (!named.length) return message;
  const lines = named.map(
    ({ page, shot }) =>
      `(@${page.tab} is the page at ${page.address} in a Web tab beside you${shot ? ': a screenshot of all of it is attached' : ''}.)`,
  );
  return `${message}\n\n${lines.join('\n')}`;
}

/** A line in the list over the box: a command or a file to put in it (`take`), or, in a list a command opened, a choice
 *  made at once (`pick`), ticked when it is the one now. */
type Suggestion = {
  id: string;
  name: string;
  note: string;
  icon: string;
  take: string;
  pick?: () => void;
  on?: boolean;
  /** What follows a command's name, and, on the first command of a group, the group's heading. */
  hint?: string;
  group?: string;
};

/** What a command the app answers itself opened in place of the suggestions: one of its choices to pick. */
type Opened = 'model' | 'effort';
const openedTitles: Record<Opened, string> = { model: 'Model', effort: 'Effort' };

/** The reply box. Return sends, Shift-Return starts a new line, and the box grows with what is typed up to a few
 *  lines. While the agent is working the send button is a stop button. What is typed and not sent is kept for each
 *  agent, so going to another screen and back loses nothing; a tab can add to it (a file to mention, say). */

export function Composer({
  agent,
  working,
  placeholder,
  plain,
  toTerminal,
}: {
  agent: Agent;
  working: boolean;
  placeholder?: string;
  plain?: boolean;
  toTerminal?: () => void;
}) {
  const label = placeholder ?? `Reply to ${agent.name}`;
  const source = useSource();
  const field = useRef<HTMLTextAreaElement>(null);
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === agent.runtime));
  // The models its coding agent offers, and the one it runs.
  const models = useModels(agent);
  const modelId = useWorld((world) => world.conversations[agent.id]?.modelId ?? null);
  const talk = useWorld((world) => world.conversations[agent.id]);
  const shells = useWorld((world) => world.workspaces[agent.id]?.terminals ?? noShells);
  const pages = Object.values(useStore(webPages, (all) => all[agent.id] ?? noPages));
  const kept = useStore(ui, (state) => state.drafts[agent.id] ?? '');
  const asked = useStore(ui, (state) => state.replyAsked);
  // A box that only answers one question keeps its words to itself.
  const [own, setOwn] = useState('');
  const text = plain ? own : kept;
  const setText = (next: string) => (plain ? setOwn(next) : setDraft(agent.id, next));
  const dictation = useDictation(field, text, setText);
  const files = useStore(attached, (all) => all[agent.id] ?? noFiles);
  const quoted = useStore(quotes, (all) => all[agent.id] ?? noQuotes);
  const picked = useStore(elements, (all) => all[agent.id] ?? noElements);
  const pickedList = useRef<HTMLUListElement>(null);
  const pickedBefore = useRef(picked.length);
  // An element picked shows at once: the list, past a few rows, scrolls to its end, where the new one is.
  useEffect(() => {
    const list = pickedList.current;
    if (list && picked.length > pickedBefore.current) list.scrollTop = list.scrollHeight;
    pickedBefore.current = picked.length;
  }, [picked.length]);
  // Words being dictated are in the box already, though not yet in the draft: there is something to send.
  const ready =
    dictation.shown.text.trim().length > 0 || (!plain && (files.length > 0 || quoted.length > 0 || picked.length > 0));
  const sending = useRef(false);
  const { own: ownCommands, groups } = useCommands(agent);
  const [found, setFound] = useState<FileMatch[]>([]);
  const [at, setAt] = useState(0);
  /** Escape closes the suggestions until the draft changes. */
  const [closed, setClosed] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  // `@` and part of a name: the agent's files that match, read a moment after the typing stops.
  const typed = plain ? null : mentionTyped(text);
  const shellAsked = plain ? null : shellTyped(text);
  useEffect(() => {
    setFound([]);
    if (typed === null) return;
    let alive = true;
    const wait = window.setTimeout(() => {
      source.findFiles(agent.id, typed).then(
        (matches) => alive && setFound(matches.slice(0, LISTED)),
        () => alive && setFound([]),
      );
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(wait);
    };
  }, [source, agent.id, typed]);

  /**
   * Murmello's own commands, which never reach the coding agent. `/model` and `/effort` open their choices over the
   * box, or make the one named after them; one that can't here (no models listed yet) goes to the coding agent as it
   * is. A command with a view of its own (`/context`, `/mcp`, a panel) opens it in the window's sheet, whatever follows
   * it, except `/permissions <mode>`, which sets the mode, and `/output-style <style>`, which the coding agent sets.
   */
  const modes = runtime?.modes ?? [];
  const efforts = talk?.efforts ?? noChoices;
  const choiceNamed = <T extends { id: string; name: string }>(choices: T[], said: string) => {
    const wanted = said.toLowerCase();
    return (
      choices.find((each) => each.id.toLowerCase() === wanted || each.name.toLowerCase() === wanted) ??
      choices.find((each) => each.name.toLowerCase().startsWith(wanted) || each.id.toLowerCase().startsWith(wanted))
    );
  };
  const runs: Record<string, (rest: string) => boolean | 'kept'> = {
    model: (rest) => {
      if (!models.length) return false;
      if (!rest) {
        setOpened('model');
        return true;
      }
      const model = choiceNamed(models, rest);
      if (!model) return false;
      source.setAgent(agent.id, { model: model.id });
      return true;
    },
    effort: (rest) => {
      if (!efforts.length) return false;
      if (!rest) {
        setOpened('effort');
        return true;
      }
      const effort = choiceNamed(efforts, rest);
      if (!effort) return false;
      source.setAgent(agent.id, { effort: effort.id });
      return true;
    },
    fast: (rest) => {
      const on = rest === 'on' ? true : rest === 'off' ? false : !talk?.fast;
      source.setAgent(agent.id, { fast: on });
      return true;
    },
    plan: () => {
      source.setAgent(agent.id, { mode: 'plan' });
      return true;
    },
    permissions: (rest) => {
      if (!rest) {
        openCommand(agent.id, 'permissions');
        return true;
      }
      const mode = choiceNamed(modes, rest);
      if (!mode) return false;
      source.setAgent(agent.id, { mode: mode.id });
      return true;
    },
    'output-style': (rest) => {
      if (rest) return false;
      openCommand(agent.id, 'output-styles');
      return true;
    },
    btw: (rest) => {
      if (!rest) {
        setText('/btw ');
        return 'kept';
      }
      if (source.askAside)
        askAside(agent.id, rest, (question) => source.askAside?.(agent.id, question) ?? Promise.resolve(null));
      else toast('This agent can’t take a side question yet.');
      return true;
    },
    export: () => {
      const conversation = talk?.entries ?? [];
      void navigator.clipboard.writeText(conversationMarkdown(conversation, agent.name)).then(
        () =>
          toast(talk?.earlier ? 'Copied the conversation shown, as Markdown' : 'Copied the conversation as Markdown'),
        () => toast('The conversation couldn’t be copied.'),
      );
      return true;
    },
    'extra-usage': () => {
      const outside = shell();
      if (outside) outside.openOutside(EXTRA_USAGE);
      else window.open(EXTRA_USAGE, '_blank', 'noopener');
      return true;
    },
  };
  /** Runs one of Murmello's own commands; says whether it did, else it goes to the coding agent as typed. `kept` when
   *  it put words in the box for more to be typed. */
  const runOwn = (draft: string): boolean | 'kept' => {
    if (plain) return false;
    const typedCommand = commandOf(draft);
    const mine = typedCommand && named(ownCommands, typedCommand.name);
    if (!typedCommand || !mine) return false;
    const run = runs[mine.name];
    if (run) return run(typedCommand.rest);
    if (!mine.view) return false;
    openCommand(agent.id, mine.view);
    return true;
  };

  /** The choices a command opened, as lines to pick from: picked, made at once. */
  const openedList = (): Suggestion[] => {
    const choose = (patch: Parameters<typeof source.setAgent>[1]) => () => source.setAgent(agent.id, patch);
    if (opened === 'model')
      return models.map((model) => ({
        id: model.id,
        name: model.name,
        note: '',
        icon: 'check',
        take: '',
        on: model.id === modelId,
        pick: choose({ model: model.id }),
      }));
    if (opened === 'effort')
      return efforts.map((effort) => ({
        id: effort.id,
        name: effort.name,
        note: '',
        icon: 'check',
        take: '',
        on: effort.id === talk?.effortId,
        pick: choose({ effort: effort.id }),
      }));
    return [];
  };

  // A draft that is `/` and part of a name, and nothing more: every command that matches, in its group.
  const command = !plain && text.startsWith('/') && !/\s/.test(text) ? text.slice(1).toLowerCase() : null;
  const suggestions: Suggestion[] = opened
    ? openedList()
    : closed === text
      ? []
      : command !== null
        ? narrowed(plain ? [] : groups, command).flatMap((group) =>
            group.commands.map((each, at) => ({
              id: `/${each.name}`,
              name: `/${each.name}`,
              note: each.description,
              icon: 'code',
              take: `/${each.name} `,
              ...(each.hint ? { hint: each.hint } : {}),
              ...(at === 0 ? { group: group.title } : {}),
            })),
          )
        : shellAsked !== null
          ? [
              ...shells
                .filter(
                  (each) =>
                    each.id.startsWith(shellAsked.toLowerCase()) ||
                    each.name.toLowerCase().startsWith(shellAsked.toLowerCase()),
                )
                .map((each) => ({
                  id: `@${each.id}`,
                  name: each.name,
                  note: `@${each.id}`,
                  icon: 'terminal',
                  take: withMention(text, each.id),
                })),
              ...pages
                .filter((each) => each.tab.startsWith(shellAsked.toLowerCase()))
                .map((each) => ({
                  id: `@${each.tab}`,
                  name: each.address,
                  note: `@${each.tab}`,
                  icon: 'web',
                  take: withMention(text, each.tab),
                })),
              ...found.map((each) => ({
                id: each.path,
                name: each.path,
                note: each.kind === 'folder' ? 'Folder' : '',
                icon: each.kind === 'folder' ? 'folder' : 'file',
                take: withMention(text, each.path),
              })),
            ]
          : [];
  const shown = Math.min(at, Math.max(0, suggestions.length - 1));
  // A command and the mentions in what is typed, in colour.
  const pieces = plain ? [] : markedPieces(text);
  const marking = pieces.some((piece) => piece.mark);
  const take = (suggestion: Suggestion) => {
    setText(suggestion.take);
    setAt(0);
    field.current?.focus();
  };
  /** Return on a line: a choice made, a command run as it is, a file put in the box. */
  const enter = (suggestion: Suggestion) => {
    setAt(0);
    if (suggestion.pick) {
      suggestion.pick();
      setOpened(null);
    } else if (command !== null) {
      setText('');
      if (!runOwn(suggestion.name)) post(suggestion.name);
    } else take(suggestion);
    field.current?.focus();
  };
  // The line picked stays in view as the arrows move it through a long list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: moved again each time the line picked or the list changes
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [shown, opened, command]);

  const attachAll = (files: File[]) => {
    if (plain) return;
    for (const file of files) {
      setAttaching((count) => count + 1);
      source
        .attach(agent.id, file)
        .then(
          (path) => attach(agent.id, file, path),
          (problem) => toast(problem instanceof Error ? problem.message : `${file.name} couldn’t be attached.`),
        )
        .finally(() => setAttaching((count) => count - 1));
    }
  };
  const dropped = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.files.length || plain) return;
    event.preventDefault();
    attachAll([...event.dataTransfer.files]);
  };

  // Something was put in the box from elsewhere: it takes the keyboard, with the caret after what was added.
  useEffect(() => {
    const box = field.current;
    if (!asked || plain || !box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [asked, plain]);

  const post = (said: string) => {
    if (!said.trim() && (plain || (!files.length && !quoted.length && !picked.length))) return;
    const named = plain ? [] : pagesNamed(said, pages);
    const message = (shots: Attached[], taken: { page: WebPageOpen; shot: boolean }[]) =>
      plain
        ? said
        : withAttachments(withQuotes(withElements(withPages(withShells(said, shells), taken), picked), quoted), [
            ...files,
            ...picturesOf(picked),
            ...shots,
          ]);
    if (named.length) void sendWithShots(named, message);
    else source.send(agent.id, message([], []));
    setText('');
    if (!plain) {
      clearAttached(agent.id);
      clearQuotes(agent.id);
      clearElements(agent.id);
    }
    field.current?.focus();
  };
  /** A message mentioning Web pages goes once a screenshot of each is taken and attached; one that can't be taken is
   *  said so, and the message goes without it. */
  const sendWithShots = async (
    named: WebPageOpen[],
    message: (shots: Attached[], taken: { page: WebPageOpen; shot: boolean }[]) => string,
  ) => {
    const shots: Attached[] = [];
    const taken: { page: WebPageOpen; shot: boolean }[] = [];
    for (const page of named) {
      const id = page.page();
      const png =
        id === null
          ? null
          : await shell()
              ?.web.screenshot(id)
              .catch(() => null);
      let shot = false;
      if (png) {
        const file = new File([png], `${page.tab}.png`, { type: 'image/png' });
        const path = await source.attach(agent.id, file).catch(() => null);
        if (path) {
          shots.push({ name: file.name, path, image: true });
          shot = true;
        }
      }
      if (!shot) toast(`A screenshot of ${page.address} couldn’t be taken; the message goes without it.`);
      taken.push({ page, shot });
    }
    source.send(agent.id, message(shots, taken));
  };
  /** Sends what the box holds. Sent while dictating, the dictation ends first, and its last words go with the rest
   *  once they have settled (a moment); a second Return meanwhile sends nothing twice. */
  const send = () => {
    if (!ready || sending.current) return;
    if (!dictation.active && !plain) {
      const ran = runOwn(text);
      if (ran === 'kept') return;
      if (ran) return setText('');
    }
    if (!dictation.active) return post(text);
    sending.current = true;
    void dictation
      .finish()
      .then(post)
      .finally(() => {
        sending.current = false;
      });
  };

  /** A picture or a file pasted is attached; pasted words go in as words. */
  const pasted = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = [...event.clipboardData.files];
    if (plain || !pastedFiles.length) return;
    event.preventDefault();
    attachAll(
      // A picture copied from a screenshot or a page comes without a name of its own.
      pastedFiles.map((file) =>
        file.name && file.name !== 'image.png'
          ? file
          : new File([file], `Pasted image.${file.type.split('/')[1] ?? 'png'}`, { type: file.type }),
      ),
    );
  };

  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Return while an input method is still composing a character belongs to the input method.
    if (event.nativeEvent.isComposing) return;
    const listed = suggestions[shown];
    if (listed && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setAt((shown + (event.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length);
      return;
    }
    if (listed && event.key === 'Tab' && !listed.pick) {
      event.preventDefault();
      take(listed);
      return;
    }
    if (listed && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      enter(listed);
      return;
    }
    if (opened && event.key === 'Escape') {
      event.preventDefault();
      setOpened(null);
      return;
    }
    if (listed && event.key === 'Escape') {
      event.preventDefault();
      setClosed(text);
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    send();
  };

  return (
    <div className="composer">
      {suggestions.length ? (
        <div
          className="menu suggest"
          role="listbox"
          ref={list}
          aria-label={opened ? openedTitles[opened] : command !== null ? 'Commands' : 'Files'}
        >
          {opened ? <p className="suggest-head">{openedTitles[opened]}</p> : null}
          {suggestions.map((suggestion, index) => (
            <Fragment key={suggestion.id}>
              {suggestion.group ? (
                <p className="suggest-head" role="presentation">
                  {suggestion.group}
                </p>
              ) : null}
              <button
                type="button"
                className={cx('mi', index === shown && 'on')}
                role="option"
                aria-selected={index === shown}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => enter(suggestion)}
              >
                {suggestion.pick ? (
                  <Icon name="check" className={cx(!suggestion.on && 'unseen')} />
                ) : (
                  <Icon name={suggestion.icon} />
                )}
                <span className="grow clip">
                  <b className={cx(command === null && !opened && 'mono')}>
                    {command !== null ? <span className="mono">{suggestion.name}</span> : suggestion.name}
                    {suggestion.hint ? <span className="cmd-hint">{suggestion.hint}</span> : null}
                  </b>
                  {suggestion.note ? <small>{suggestion.note}</small> : null}
                </span>
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}
      {plain ? null : <ProfileSignInLine agent={agent} />}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a press on the box around the field only puts the keyboard in the field, which the keyboard reaches directly */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a press on the box around the field only puts the keyboard in the field, which the keyboard reaches directly */}
      <div
        className="box"
        onClick={(event) => event.target === event.currentTarget && field.current?.focus()}
        onDragOver={(event) => !plain && event.preventDefault()}
        onDrop={dropped}
      >
        {files.length && !plain ? (
          <ul className="attached" aria-label="Attached">
            {files.map((file) => (
              <li key={file.path}>
                <AttachedChip file={file} agent={agent.id} />
                <IconButton icon="x" small label={`Remove ${file.name}`} onClick={() => detach(agent.id, file.path)} />
              </li>
            ))}
          </ul>
        ) : null}
        {picked.length && !plain ? (
          <ul className="elements" ref={pickedList} aria-label="Elements picked">
            {picked.map((each) => (
              <li key={each.id}>
                <ElementChip element={each} agent={agent.id} remove={() => removeElement(agent.id, each.id)} />
              </li>
            ))}
          </ul>
        ) : null}
        {quoted.length && !plain ? (
          <ul className="quoted" aria-label="Quoted">
            {quoted.map((quote) => (
              <li key={quote.id}>
                <Icon name="undo" size="sm" />
                <q className="clip">{quote.text.replace(/\s+/g, ' ')}</q>
                {quote.note ? (
                  <span className="quote-note" data-tip={quote.note}>
                    With note
                  </span>
                ) : null}
                <IconButton icon="x" small label="Remove the quote" onClick={() => removeQuote(agent.id, quote.id)} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className={cx('box-text', (dictation.active || marking) && 'dictating')}>
          <textarea
            ref={field}
            rows={1}
            // While dictating, the words heard and not settled yet show where they will go in the draft.
            value={dictation.shown.text}
            placeholder={dictation.listening ? 'Listening…' : label}
            aria-label={label}
            // Words still changing as they are heard are not misspellings to underline.
            spellCheck={!dictation.active}
            // With its suggestions (commands, files) it is a combobox; answering one question, a plain box.
            {...(plain
              ? {}
              : { role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': suggestions.length > 0 })}
            onChange={(event) => {
              if (dictation.active) dictation.typed(event.target.value);
              else setText(event.target.value);
              setAt(0);
              setOpened(null);
            }}
            onKeyDown={key}
            onPaste={pasted}
          />
          {dictation.active ? (
            <Dictated dictation={dictation} field={field} />
          ) : marking ? (
            <Marked pieces={pieces} field={field} />
          ) : null}
        </div>
        <div className="tools">
          {/* Where the box only answers a question, the tools that shape a whole turn are left out. */}
          {plain ? null : (
            <>
              <IconButton
                icon="plus"
                label={attaching ? 'Attaching…' : 'Attach files'}
                disabled={attaching > 0}
                onClick={() => picker.current?.click()}
              />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  attachAll([...(event.target.files ?? [])]);
                  event.target.value = '';
                }}
              />
              <ModelMenu
                models={models}
                model={modelId}
                efforts={talk?.efforts ?? noChoices}
                effort={talk?.effortId ?? null}
                fast={talk?.fast ?? null}
                onModel={(model) => source.setAgent(agent.id, { model })}
                onEffort={(effort) => source.setAgent(agent.id, { effort })}
                onFast={(fast) => source.setAgent(agent.id, { fast })}
              />
              <Picker
                label="What it may do without asking"
                value={agent.mode}
                options={(runtime?.modes ?? [{ id: agent.mode, name: agent.mode, means: '' }]).map((mode) => ({
                  id: mode.id,
                  name: mode.name,
                  note: mode.means,
                  danger: mode.id === 'bypass',
                  short: modeShort(mode.id, mode.name),
                }))}
                onPick={(mode) => source.setAgent(agent.id, { mode })}
              />
            </>
          )}
          <span className="grow" />
          <ContextMeter agent={agent.id} />
          <DictateButton dictation={dictation} />
          {plain ? null : <DevServers agent={agent} />}
          {toTerminal ? (
            <IconButton icon="terminal" label="Open the conversation in its own terminal" onClick={toTerminal} />
          ) : null}
          {working && !ready ? (
            <button
              type="button"
              className="send"
              aria-label={`Stop ${agent.name}`}
              data-tip="Stop"
              onClick={() => source.stop(agent.id)}
            >
              <Icon name="stop" />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              aria-label="Send"
              data-tip="Send"
              data-keys="↩"
              disabled={!ready}
              onClick={send}
            >
              <Icon name="return" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A mode in a narrow reply box: a letter or two. */
const modeShorts: Record<string, string> = { auto: 'A', manual: 'M', 'accept-edits': 'AE', plan: 'P', bypass: 'BP' };
const modeShort = (id: string, name: string) =>
  modeShorts[id] ??
  name
    .split(/[\s-]+/)
    .map((word) => word.charAt(0).toUpperCase())
    .join('')
    .slice(0, 2);

const noFiles: Attached[] = [];
const noQuotes: Quote[] = [];
const noElements: PickedElement[] = [];
const noChoices: { id: string; name: string }[] = [];
const noShells: TerminalInfo[] = [];
const noPages: Record<string, WebPageOpen> = {};

/** A file attached to a message: a picture's preview where this window has it, else its kind's glyph, and its name. */
export function AttachedChip({ file, agent }: { file: Attached; agent: string }) {
  const source = useSource();
  const preview = useStore(previews, (all) => all[file.path]);
  // Nothing drawn here (a document, a message from before a reload): the system's thumbnail, where it can make one.
  useEffect(() => {
    const thumbnail = source.thumbnail;
    if (!preview && thumbnail) askThumbnail(file.path, () => thumbnail(agent, file.path));
  }, [preview, source, agent, file.path]);
  // What kind of file it is, as its name's ending says it: PDF, ZIP, TXT.
  const kind = /\.([A-Za-z0-9]{1,5})$/.exec(file.name)?.[1]?.toUpperCase();
  return (
    <span
      className={cx('attached-chip', preview?.kind)}
      data-tip={file.name}
      data-tip-above=""
      role="img"
      aria-label={file.name}
    >
      {preview?.kind === 'picture' ? (
        <img src={preview.url} alt="" />
      ) : preview?.kind === 'text' ? (
        <span className="text-thumb" aria-hidden="true">
          {preview.text}
        </span>
      ) : (
        <>
          <Icon name={file.image ? 'camera' : 'file'} />
          {kind ? <small>{kind}</small> : null}
        </>
      )}
    </span>
  );
}
