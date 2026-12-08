import {
  Fragment,
  type KeyboardEvent,
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button, cx, Icon, IconButton, WorkingMark } from '../kit.tsx';
import { type Following, follow } from '../lib/follow.ts';
import { keyed } from '../lib/keyed.ts';
import { shortcut } from '../lib/keys.ts';
import { Picker } from '../lib/Picker.tsx';
import { canSpeak, speak, stopSpeaking, useSpeaking } from '../lib/speak.ts';
import { took, turnClock } from '../lib/time.ts';
import { toast } from '../lib/toast.tsx';
import { splitAttachments } from '../model/attached.ts';
import { splitElements } from '../model/elements.ts';
import { issueLine, splitIssue } from '../model/given-issue.ts';
import { logged, newAfter, stillNew } from '../model/new-since.ts';
import { setUpLine, splitSetUp } from '../model/profile-setup.ts';
import { revealFile } from '../model/reveal.ts';
import { sent } from '../model/sent.ts';
import { useStore } from '../model/store.ts';
import type { Answer, ChangedInTurn, Conversation, Entry, Question, Step, SubagentView } from '../model/types.ts';
import { go, takeBackToDraft } from '../model/ui.ts';
import { openPublished } from '../model/web-pages.ts';
import { webSettings } from '../model/web-settings.ts';
import { agentIn, useSource, useWorld } from '../world.tsx';
import { Asides } from './Asides.tsx';
import { CommandOutput, CopyText } from './CommandOutput.tsx';
import { AttachedChip } from './Composer.tsx';
import { ElementChip } from './ElementChip.tsx';
import { IssueCard } from './IssueCard.tsx';
import { NotConnected } from './NotConnected.tsx';
import { ProfileSetUpCard } from './ProfileSetUpCard.tsx';
import { Prose } from './Prose.tsx';
import { QuoteSelection } from './Quote.tsx';
import { Widget } from './Widget.tsx';

/** Words with `code` between backticks set in the code face. */
export function words(text: string): ReactNode[] {
  // Between backticks is every other part: the odd ones.
  return keyed(
    text.split('`').map((part, at) => ({ part, code: at % 2 === 1 })),
    (each) => `${each.code}:${each.part}`,
  ).map(({ item, key }) =>
    item.code ? <code key={key}>{item.part}</code> : <Fragment key={key}>{item.part}</Fragment>,
  );
}

/** What an agent is waiting on the person for, if anything: its first question still unanswered. */
export function waitingOn(conversation: Conversation | undefined): Question | null {
  const found = conversation?.entries.find(
    (entry) => (entry.kind === 'ask' || entry.kind === 'choice') && entry.answer === null,
  );
  return found && (found.kind === 'ask' || found.kind === 'choice') ? found : null;
}

const stepGlyph: Record<Step['kind'], string> = { read: 'file', edit: 'changes', run: 'terminal' };

/** A path of the agent's, from the top of the folder it works in; null for one outside it. */
function inFolder(path: string, place: string): string | null {
  const top = place.replace(/\/+$/, '');
  return top && path.startsWith(`${top}/`) ? path.slice(top.length + 1) : null;
}

/** What a person reads by looking at it: a page, a picture or a note. */
const LOOKED_AT = /\.(html?|mdx?|markdown|svg|png|jpe?g|gif|webp|avif)$/i;

/** A page an agent published, as a reply links it: a Claude artifact. */
const PUBLISHED = /https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+/g;

/** What the agent makes, opened as it makes it, where the person keeps that on (the Web tab's More settings): a page,
 *  picture or note it writes in its folder in its Files tab, for a write that ends while its turn runs; a page it
 *  publishes in a new Web tab, as the step that published it ends (or, where the step doesn't say, as a reply links it
 *  after that step), while the turn goes on. What is read with the conversation stays where it is, and code, read in
 *  Changes, isn't opened at every edit. */
function useShowMade(agent: string, conversation: Conversation) {
  const on = useStore(webSettings, (all) => all.openWritten);
  const place = useWorld((world) => agentIn(world, agent)?.place ?? '');
  const handled = useRef<Set<string> | null>(null);
  useEffect(() => {
    const written: { key: string; path: string }[] = [];
    const published: { key: string; url: string }[] = [];
    let publishing = false;
    for (const entry of conversation.entries.slice(-6)) {
      if (entry.kind === 'mine') publishing = false;
      if (entry.kind === 'say' && publishing && !entry.streaming) {
        for (const url of entry.text.match(PUBLISHED) ?? []) published.push({ key: `${entry.id}:${url}`, url });
      }
      if (entry.kind !== 'steps') continue;
      entry.steps.forEach((step, at) => {
        if (step.running || step.failed) return;
        if (step.label === 'Artifact') publishing = true;
        for (const url of step.published ?? []) published.push({ key: `${entry.id}:${at}:${url}`, url });
        if (step.kind !== 'edit' || /^(delet|mov)/i.test(step.label)) return;
        const path = step.paths?.findLast((each) => LOOKED_AT.test(each));
        if (path) written.push({ key: `${entry.id}:${at}`, path });
      });
    }
    const first = handled.current === null;
    if (first) handled.current = new Set();
    const seen = handled.current ?? new Set<string>();
    const fresh = written.filter((each) => !seen.has(each.key));
    const freshPages = published.filter((each) => !seen.has(each.key));
    for (const each of [...fresh, ...freshPages]) seen.add(each.key);
    if (first || !on) return;
    const inside = conversation.working && fresh.length ? inFolder(fresh.at(-1)!.path, place) : null;
    if (inside) revealFile(agent, inside);
    const page = freshPages.at(-1);
    if (page) openPublished(agent, page.url);
  }, [agent, conversation.entries, conversation.working, on, place]);
}

/** The files a step read or changed, each a link that shows it in the Files tab when it is in the agent's folder. */
function StepPaths({ agent, paths }: { agent: string; paths: string[] }) {
  const place = useWorld((world) => agentIn(world, agent)?.place ?? '');
  return (
    <span className="step-paths">
      {paths.slice(0, 4).map((path) => {
        const inside = inFolder(path, place);
        const name = path.split('/').at(-1) ?? path;
        return inside ? (
          <button
            type="button"
            className="mono"
            key={path}
            data-tip={`Show ${inside} in Files`}
            onClick={() => revealFile(agent, inside)}
          >
            {name}
          </button>
        ) : (
          <span className="mono" key={path} data-tip={path}>
            {name}
          </span>
        );
      })}
      {paths.length > 4 ? <span>{`+${paths.length - 4}`}</span> : null}
    </span>
  );
}

/** What a run of steps did, in one line: "Read 2 files, ran 3 commands, edited README.md". */
function stepsWords(steps: Step[]): string {
  // One step says what it did in its own words.
  const only = steps.length === 1 ? steps[0] : undefined;
  if (only) return named(only.label, only.paths);
  const count = (kind: Step['kind']) => steps.filter((step) => step.kind === kind).length;
  const reads = count('read'),
    runs = count('run'),
    edits = steps.filter((step) => step.kind === 'edit');
  const edited = [...new Set(edits.flatMap((step) => step.diff?.map((each) => each.path) ?? step.paths ?? []))];
  const parts = [
    reads ? (reads === 1 ? 'read a file' : `read ${reads} files`) : '',
    runs ? (runs === 1 ? 'ran a command' : `ran ${runs} commands`) : '',
    edits.length
      ? edited.length === 1
        ? `edited ${edited[0]?.split('/').at(-1)}`
        : `edited ${edited.length || edits.length} files`
      : '',
  ].filter(Boolean);
  const said = parts.join(', ') || (steps.length === 1 ? 'used a tool' : `used ${steps.length} tools`);
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** The pictures a run of steps read, by path, at most `most`. */
const picturesOf = (steps: Step[], most = 3) =>
  [...new Set(steps.filter((step) => step.kind === 'read').flatMap((step) => step.paths ?? []))]
    .filter((path) => PICTURE.test(path))
    .slice(0, most);

/** A run of steps' line: what they did, their lines added and removed, how many failed, and at its far end the
 *  pictures they read. */
function StepsLine({
  steps,
  agent,
  words,
  open,
  toggle,
  live,
  after,
}: {
  steps: Step[];
  agent: string;
  words: string;
  open: boolean;
  toggle: () => void;
  live?: ReactNode;
  after?: ReactNode;
}) {
  const added = steps.reduce((sum, step) => sum + step.added, 0);
  const removed = steps.reduce((sum, step) => sum + step.removed, 0);
  const failed = steps.filter((step) => step.failed).length;
  const pictures = picturesOf(steps);
  return (
    <div className="stepline">
      <button type="button" className="stepgroup-head" aria-expanded={open} onClick={toggle}>
        {live}
        <span className="clip">{words}</span>
        {after}
        {added ? <span className="add">+{added}</span> : null}
        {removed ? <span className="del">&minus;{removed}</span> : null}
        {failed ? <span className="del">{`${failed} failed`}</span> : null}
        <Icon name={open ? 'down' : 'right'} size="sm" />
      </button>
      {pictures.length ? (
        <span className="stepline-pictures">
          {pictures.map((path) => (
            <Picture agent={agent} path={path} key={path} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

/** A run of steps, folded to one quiet line of what they did, opened at a press to each step. */
function Steps({ steps, agent }: { steps: Step[]; agent: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cx('stepgroup', open && 'open')}>
      <StepsLine steps={steps} agent={agent} words={stepsWords(steps)} open={open} toggle={() => setOpen(!open)} />
      {open ? <StepList steps={steps} agent={agent} /> : null}
    </div>
  );
}

function StepList({ steps, agent }: { steps: Step[]; agent: string }) {
  return (
    <ul className="steps">
      {keyed(steps, (step) => `${step.label}:${step.code}`).map(({ item: step, key }) => (
        <StepRow step={step} agent={agent} key={key} />
      ))}
    </ul>
  );
}

/** A step's words with each file it names said by its name alone: "Read shot.png", not its whole path. */
const named = (label: string, paths: string[] | undefined) =>
  (paths ?? []).reduce((words, path) => words.split(path).join(path.split('/').at(-1) ?? path), label);

function StepRow({ step, agent }: { step: Step; agent: string }) {
  const [open, setOpen] = useState(false);
  const opens = !!step.diff?.some((each) => each.rows?.length);
  return (
    <>
      <li
        className={cx(opens && 'opens', open && 'open')}
        {...(opens ? { onClick: () => setOpen(!open), 'aria-expanded': open } : {})}
      >
        <Icon name={stepGlyph[step.kind]} />
        {/* What it did in words, and under them the command it ran or the files it named, which open. */}
        <span className="step-text">
          <span className="step-label">{named(step.label, step.paths)}</span>
          {step.paths?.length ? (
            <StepPaths agent={agent} paths={step.paths} />
          ) : step.code ? (
            <span className="mono step-code">{step.code}</span>
          ) : null}
        </span>
        <span className="step-meta">
          {step.exitCode !== undefined && step.exitCode !== 0 ? (
            <b className="del" data-tip="Its exit code">{`exit ${step.exitCode}`}</b>
          ) : null}
          {step.durationMs !== undefined ? <small className="took">{took(step.durationMs)}</small> : null}
          {step.added ? <b className="add">+{step.added}</b> : null}
          {step.removed ? <b className="del">&minus;{step.removed}</b> : null}
          {opens ? <Icon name={open ? 'down' : 'right'} size="sm" /> : null}
        </span>
      </li>
      {open && step.diff ? (
        <li className="step-diff">
          {step.diff.map((each, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an edit's changes in the order it made them
            <div className="step-diff-file" key={at}>
              {step.diff && step.diff.length > 1 ? <small className="mono">{each.path.split('/').at(-1)}</small> : null}
              {each.rows ? (
                <pre>
                  {each.rows.map((row, line) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a change's lines in order
                    <div className={`dl ${row.kind}`} key={line}>
                      <span className="dm">{row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' '}</span>
                      {row.text || ' '}
                    </div>
                  ))}
                </pre>
              ) : (
                <small className="quiet">Too long to show here: open it in Changes.</small>
              )}
            </div>
          ))}
        </li>
      ) : null}
    </>
  );
}

/** The pictures a step can show of what it read: the kinds the page draws as data. */
const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;

/** A picture the agent looked at, small, read from its folder as the Files tab reads it; a press shows it there. */
function Picture({ agent, path }: { agent: string; path: string }) {
  const source = useSource();
  const place = useWorld((world) => agentIn(world, agent)?.place ?? '');
  const inside = inFolder(path, place);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!inside) return;
    let current = true;
    source
      .files(agent)
      .preview(inside)
      .then((read) => {
        const content = read.content;
        if (
          current &&
          content.kind === 'image' &&
          /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(content.contentType) &&
          /^[A-Za-z0-9+/=]+$/.test(content.data)
        )
          setUrl(`data:${content.contentType};base64,${content.data}`);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [agent, inside, source]);
  if (!inside || !url) return null;
  return (
    <button
      type="button"
      className="step-picture"
      data-tip={`Show ${inside} in Files`}
      onClick={() => revealFile(agent, inside)}
    >
      <img src={url} alt={inside.split('/').at(-1) ?? inside} />
    </button>
  );
}

/** Its reasoning, folded to a quiet line that opens to it. */
function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cx('thought', open && 'open')}>
      <button type="button" className="thought-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'down' : 'right'} size="sm" />
        <span>Thought</span>
      </button>
      {open ? <Prose text={text} /> : null}
    </div>
  );
}

const subagentWords: Record<SubagentView['state'], string> = {
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

/** A subagent it set going: its task, and what it is doing now, or what it found once done (opened at a press). */
export function SubagentRow({ subagent }: { subagent: SubagentView }) {
  const [open, setOpen] = useState(false);
  const running = subagent.state === 'running';
  return (
    <div className={cx('subagent', `is-${subagent.state}`, open && 'open')}>
      <button
        type="button"
        className="subagent-head"
        aria-expanded={open}
        disabled={!subagent.result}
        onClick={() => setOpen(!open)}
      >
        {running ? <WorkingMark size={14} /> : <Icon name={subagent.state === 'done' ? 'check' : 'x'} size="sm" />}
        <span className="subagent-task clip">{subagent.task}</span>
        {subagent.type ? <small className="subagent-type">{subagent.type}</small> : null}
        <span className="grow" />
        <small>
          {running
            ? (subagent.step ?? subagentWords.running)
            : `${subagentWords[subagent.state]}${subagent.endedAt ? ` · ${took(subagent.endedAt - subagent.startedAt)}` : ''}`}
        </small>
      </button>
      {open && subagent.result ? <Prose text={subagent.result} /> : null}
    </div>
  );
}

/** Its plan, at the foot of the conversation: each step ticked as it is done, the one in hand marked; gone once all
 *  of it is done. */
function Plan({ plan }: { plan: NonNullable<Conversation['plan']> }) {
  if (plan.every((entry) => entry.status === 'completed')) return null;
  return (
    <ol className="plan" aria-label="Its plan">
      {plan.map((entry, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the plan's steps in its own order
        <li key={at} className={`is-${entry.status}`}>
          <i className="plan-mark" aria-label={entry.status.replace('_', ' ')} role="img" />
          <span>{entry.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** The files a turn changed, at its end, each as a chip: its name and lines added and removed, opened at a press to
 *  its changes, and Undo, which takes the turn's changes back out of it. */
function Changed({ files, agent }: { files: ChangedInTurn[]; agent: string }) {
  const source = useSource();
  const [open, setOpen] = useState<string | null>(null);
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const place = useWorld((world) => agentIn(world, agent)?.place ?? '');

  // Each change put back as it was, the last first: its text found where it put it, and what it replaced written
  // there. A file it wrote whole has nothing to put back, so it goes back to how it was last committed (or away).
  const undo = async (file: ChangedInTurn) => {
    const inside = inFolder(file.path, place);
    if (!inside) return;
    setBusy(file.path);
    try {
      if (file.edits.some((edit) => !edit.before)) {
        // One that failed has said why itself, and the file stays one that can be put back.
        if (!(await source.discard(agent, inside))) return;
        toast(`Put ${inside.split('/').at(-1)} back as it was last committed`);
      } else {
        const files = source.files(agent);
        const read = await files.preview(inside);
        if (read.content.kind !== 'text') throw new Error('It can’t be read as text.');
        let text = read.content.text;
        for (const edit of [...file.edits].reverse()) {
          const at = text.lastIndexOf(edit.after);
          if (at < 0) throw new Error('It changed since, so it wasn’t put back.');
          text = text.slice(0, at) + edit.before + text.slice(at + edit.after.length);
        }
        await files.write(inside, new TextEncoder().encode(text), read.modified);
      }
      setUndone(new Set([...undone, file.path]));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'It wasn’t put back.');
    } finally {
      setBusy(null);
    }
  };

  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  return (
    <section className="changed" aria-label="Files changed">
      <header>
        <b>{files.length === 1 ? '1 file changed' : `${files.length} files changed`}</b>
        {added ? <span className="add">+{added}</span> : null}
        {removed ? <span className="del">&minus;{removed}</span> : null}
      </header>
      {/* As many files as it holds, a few in view and the rest a scroll away. */}
      <div className="changed-list">
        {files.map((file) => {
          const inside = inFolder(file.path, place);
          const shown = open === file.path;
          const gone = undone.has(file.path);
          return (
            <div key={file.path} className={cx('chipfile', shown && 'open', gone && 'undone')}>
              <div className="chipfile-row">
                <button
                  type="button"
                  className="chipfile-name"
                  aria-expanded={shown}
                  data-tip={inside ?? file.path}
                  onClick={() => setOpen(shown ? null : file.path)}
                >
                  <Icon name="code" size="sm" />
                  <span className="clip">{file.path.split('/').at(-1)}</span>
                  {file.added ? <span className="add">+{file.added}</span> : null}
                  {file.removed ? <span className="del">&minus;{file.removed}</span> : null}
                </button>
                <span className="grow" />
                {gone ? (
                  <small className="quiet">Undone</small>
                ) : inside ? (
                  <button
                    type="button"
                    className="chipfile-undo"
                    disabled={busy === file.path}
                    onClick={() => void undo(file)}
                  >
                    {busy === file.path ? 'Undoing…' : 'Undo'}
                  </button>
                ) : null}
              </div>
              {shown ? (
                <div className="step-diff">
                  {file.changes.map((rows, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the turn's changes to the file, in order
                    <div className="step-diff-file" key={at}>
                      {rows ? (
                        <pre>
                          {rows.map((row, line) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: a change's lines in order
                            <div className={`dl ${row.kind}`} key={line}>
                              <span className="dm">{row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' '}</span>
                              {row.text || ' '}
                            </div>
                          ))}
                        </pre>
                      ) : (
                        <small className="quiet">Too long to show here: open it in Changes.</small>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const answered: Record<Answer, string> = { once: 'Allowed once', always: 'Always allowed', deny: 'Denied' };

/** A question once it is answered: one quiet line that says what was decided. */
function Decided({ glyph, children }: { glyph: string; children: ReactNode }) {
  return (
    <ul className="steps">
      <li>
        <Icon name={glyph} />
        <span className="clip">{children}</span>
      </li>
    </ul>
  );
}

/** The answers to a question as a list to pick from, the first picked, and Answer to give the one picked (or Enter on
 *  it, or ⌘↩). Each says what it does where that isn't plain; `small` is for where the question sits in a card or a
 *  narrow pane, and leaves that out. */
export function Answers({
  agent,
  question,
  small,
}: {
  agent: string;
  question: Question;
  small?: boolean | undefined;
}) {
  const source = useSource();
  const [picked, setPicked] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const answer = (given: Answer) => () => source.answer(agent, question.id, given);
  const options: { key: string; words: string; about?: string; give: () => void }[] =
    question.kind === 'choice'
      ? question.options.map((option) => ({
          key: option,
          words: option,
          give: () => source.choose(agent, question.id, option),
        }))
      : [
          {
            key: 'once',
            words: 'Allow once',
            about: 'It runs this time, and asks again the next.',
            give: answer('once'),
          },
          {
            key: 'always',
            words: question.always,
            about: 'It runs now, and from now on without asking.',
            give: answer('always'),
          },
          {
            key: 'deny',
            words: 'Deny',
            about: 'It doesn’t run. Tell it what to do instead, if you like.',
            give: answer('deny'),
          },
        ];
  const give = () => options[picked]?.give();
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey || (event.target as HTMLElement).getAttribute('role') === 'radio')
    ) {
      event.preventDefault();
      give();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (picked + step + options.length) % options.length;
    setPicked(next);
    list.current?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keys pressed on the answers inside it bubble here
    <div className={cx('answers', small && 'sm')} onKeyDown={keys}>
      <div role="radiogroup" aria-label="Answers" ref={list}>
        {options.map((option, at) => (
          <button
            type="button"
            role="radio"
            aria-checked={at === picked}
            tabIndex={at === picked ? 0 : -1}
            className={cx('answer', at === picked && 'on')}
            key={option.key}
            onClick={() => setPicked(at)}
          >
            <i className="radio" aria-hidden="true" />
            <span className="grow">
              <b>{option.words}</b>
              {option.about && !small ? <small>{option.about}</small> : null}
            </span>
          </button>
        ))}
      </div>
      <div className="afoot">
        <Button kind="pri" small keys={shortcut('↩')} onClick={give}>
          Answer
        </Button>
      </div>
    </div>
  );
}

function Asked({ entry, agent, small }: { entry: Question; agent: string; small?: boolean | undefined }) {
  if (entry.answer !== null) {
    return entry.kind === 'ask' ? (
      <Decided glyph={entry.answer === 'deny' ? 'x' : 'check'}>
        {answered[entry.answer]}
        <span className="mono"> {entry.command}</span>
      </Decided>
    ) : (
      <Decided glyph="check">Chose "{entry.answer}"</Decided>
    );
  }
  return (
    <div className={cx('ask', small && 'sm')} role="group" aria-label={entry.title}>
      <div className="qhead">
        <h3>{entry.title}</h3>
        {entry.kind === 'ask' ? <div className="code">{entry.command}</div> : null}
        {entry.kind === 'ask' && !small ? <small>{entry.where}</small> : null}
      </div>
      <Answers agent={agent} question={entry} small={small} />
    </div>
  );
}

/** Starts a new agent with the conversation up to an event and goes to it, the words it hands back in its reply box. */
function ForkButton({ agent, event, label }: { agent: string; event: number; label: string }) {
  const source = useSource();
  const [forking, setForking] = useState(false);
  if (!source.fork) return null;
  const fork = () => {
    setForking(true);
    source
      .fork?.(agent, event)
      .then(
        (made) => {
          go({ screen: 'agent', agent: made.agent });
          if (made.draft) takeBackToDraft(made.agent, made.draft);
        },
        (error: unknown) => toast(error instanceof Error ? error.message : 'The agent couldn’t be forked.'),
      )
      .finally(() => setForking(false));
  };
  return <IconButton icon="fork" label={label} small disabled={forking} onClick={fork} />;
}

/** The two ways back to before one of the person's messages: with its files, or the conversation alone. */
const rewindWays = [
  {
    id: 'files',
    name: 'Conversation and files',
    note: 'Goes back to before this message, and its files go back to how they were then',
  },
  { id: 'conversation', name: 'Conversation only', note: 'Goes back to before this message. Files stay as they are' },
];

/** Takes the conversation back to before one of the person's messages, its words back in the reply box; a menu at
 *  the button asks whether its files go back too. Not while a turn runs, which has to be stopped first. */
function RewindButton({ agent, event, text }: { agent: string; event: number; text: string }) {
  const source = useSource();
  const working = useWorld((world) => !!world.conversations[agent]?.working);
  const [going, setGoing] = useState(false);
  if (!source.rewind) return null;
  if (working) return <IconButton icon="rewind" label="Stop it first to rewind" small aria-disabled />;
  const rewind = (way: string) => {
    setGoing(true);
    source
      .rewind?.(agent, event, way === 'files')
      .catch(() => false)
      .then((back) => {
        if (back) takeBackToDraft(agent, text);
        else toast('The conversation couldn’t be taken back.');
      })
      .finally(() => setGoing(false));
  };
  return (
    <Picker
      look="icon"
      small
      icon="rewind"
      label="Rewind"
      value={null}
      options={rewindWays}
      disabled={going}
      onPick={rewind}
    />
  );
}

/** Reads a reply aloud, or stops it; it stops too when the reply leaves the page. */
function SpeakButton({ id, text }: { id: string; text: string }) {
  const speaking = useSpeaking(id);
  useEffect(() => () => stopSpeaking(id), [id]);
  return (
    <IconButton
      icon={speaking ? 'stop' : 'speak'}
      label={speaking ? 'Stop reading' : 'Read aloud'}
      small
      onClick={() => (speaking ? stopSpeaking(id) : speak(id, text))}
    />
  );
}

/** A message with what can be done to it in a row of small glyphs under it, shown while the pointer or the keyboard is
 *  on the message, and always under the reply the conversation ends with (`ends`). */
function WithActions({
  children,
  acts,
  mine,
  ends,
  rise,
}: {
  children: ReactNode;
  acts: ReactNode;
  mine?: boolean;
  ends?: boolean;
  rise: string | false;
}) {
  return (
    <div className={cx('msg', mine && 'is-mine', ends && 'ends', rise)}>
      {children}
      <div className="msg-acts">{acts}</div>
    </div>
  );
}

/** One entry of a conversation. An entry that did not change is not drawn again, so words arriving in the last one
 *  cost only that one. `fresh` is an entry that arrived while the conversation was open: it rises into place. `ends`
 *  is the reply the conversation ends with, once its turn is over. `small` (a card) leaves out what can be done to a
 *  message. */
const EntryView = memo(function EntryView({
  entry,
  agent,
  fresh,
  small,
  ends,
}: {
  entry: Entry;
  agent: string;
  fresh: boolean;
  small?: boolean | undefined;
  ends?: boolean;
}) {
  const rise = fresh && 'rise';
  switch (entry.kind) {
    case 'mine': {
      // Files attached to it show as what they are, not as the paths the agent was given: above its words, as the
      // reply box has them.
      // Elements picked on a page show as they did in the reply box, each with its screenshot.
      // An issue given from the Issues tab shows as a card, the instructions sent after it folded into the card; so
      // does a profile given to set up.
      const { text: asked, setUp } = splitSetUp(entry.text);
      const { text: after, issue } = splitIssue(asked);
      const { text: words, files: all } = splitAttachments(after);
      const { text: rest, elements: picked } = splitElements(words);
      const text = issue?.asked || setUp ? '' : rest;
      const card = setUp ? (
        <ProfileSetUpCard setUp={setUp} told={rest} />
      ) : issue ? (
        <IssueCard issue={issue} told={issue.asked ? rest : ''} />
      ) : null;
      const files = all.filter((file) => !picked.some((each) => each.pictureName === file.name));
      const chips = files.length ? (
        <span className="attached sent">
          {files.map((file) => (
            <AttachedChip file={file} agent={agent} key={file.path} />
          ))}
        </span>
      ) : null;
      const pickedChips = picked.length ? (
        <span className="elements sent">
          {picked.map((each, at) => (
            <ElementChip
              element={{ ...each, picture: all.find((file) => file.name === each.pictureName)?.path ?? null }}
              agent={agent}
              // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's elements never change order
              key={at}
            />
          ))}
        </span>
      ) : null;
      const acting = !small && !entry.sending;
      const bubble = entry.from ? (
        <div className={cx('mine from', !acting && rise)}>
          <small>{`From ${entry.from}`}</small>
          {card}
          {chips}
          {pickedChips}
          {text ? <p>{text}</p> : null}
        </div>
      ) : (
        <div
          className={cx(
            'mine',
            !text && 'only-files',
            card && !text && !chips && !pickedChips && 'gave',
            !acting && rise,
          )}
        >
          {card}
          {chips}
          {pickedChips}
          {text ? <p>{text}</p> : null}
        </div>
      );
      if (!acting) return bubble;
      // Another agent's message can only be copied: rewinding to it or forking from it is the person's own to do.
      const own = !entry.from && entry.event !== undefined ? entry.event : null;
      return (
        <WithActions
          mine
          rise={rise}
          acts={
            <>
              {text ? <CopyText text={text} /> : null}
              {own !== null ? <RewindButton agent={agent} event={own} text={entry.text} /> : null}
              {own !== null ? (
                <ForkButton agent={agent} event={own} label="Fork: a new agent from before this message" />
              ) : null}
            </>
          }
        >
          {bubble}
        </WithActions>
      );
    }
    case 'say': {
      const acting = !small && !entry.streaming && entry.last;
      const said = (
        <div className={cx('say', !acting && rise, entry.streaming && 'streaming')}>
          <Prose text={entry.text} agent={agent} streaming={entry.streaming} />
        </div>
      );
      if (!acting) return said;
      return (
        <WithActions
          rise={rise}
          ends={!!ends}
          acts={
            <>
              <CopyText text={entry.text} />
              {entry.event !== undefined ? (
                <ForkButton
                  agent={agent}
                  event={entry.event}
                  label="Fork: a new agent with the conversation up to here"
                />
              ) : null}
              {canSpeak() ? <SpeakButton id={`${agent}:${entry.id}`} text={entry.text} /> : null}
            </>
          }
        >
          {said}
        </WithActions>
      );
    }
    case 'steps':
      return (
        <div className={cx(rise)}>
          <Steps steps={entry.steps} agent={agent} />
        </div>
      );
    case 'ask':
    case 'choice':
      return (
        <div className={cx(rise)}>
          <Asked entry={entry} agent={agent} small={small} />
        </div>
      );
    case 'not-connected':
      return (
        <div className={cx(rise)}>
          <NotConnected runtime={entry.runtime} agent={agent} again={entry.again} />
        </div>
      );
    case 'notice':
      return <p className={cx('notice', rise)}>{entry.text}</p>;
    case 'spent':
      return <p className={cx('spent', rise)}>{entry.text}</p>;
    case 'changed':
      return (
        <div className={cx(rise)}>
          <Changed files={entry.files} agent={agent} />
        </div>
      );
    case 'thought':
      return (
        <div className={cx(rise)}>
          <Thought text={entry.text} />
        </div>
      );
    case 'subagent':
      return (
        <div className={cx(rise)}>
          <SubagentRow subagent={entry.subagent} />
        </div>
      );
    case 'widget':
      return (
        <div className={cx(rise)}>
          <Widget agent={agent} title={entry.title} code={entry.code} />
        </div>
      );
    case 'command':
      return <CommandOutput name={entry.name} text={entry.text} rise={rise} />;
  }
});

/** What the agent is doing while a turn runs, after the pods mark at work (the chat's at 16, a card's smaller, at 14),
 *  and the time on the turn, ticking each second. */
function Working({
  conversation,
  small,
  agent,
  steps,
}: {
  conversation: Conversation;
  small?: boolean;
  agent?: string;
  steps?: Step[] | null;
}) {
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const ticking = conversation.working !== null && conversation.since !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => tick((count) => count + 1), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  if (!conversation.working) return null;
  // It opens to the steps it is taking, or, while it thinks, to its thinking as it comes.
  const thinking = conversation.thinkingNow?.trim();
  const opens = !small && agent !== undefined && (!!steps?.length || !!thinking);
  const words = conversation.working.replace(/…$/, '');
  const clock =
    conversation.since !== undefined ? (
      <small className="clock">{turnClock(Date.now() - conversation.since)}</small>
    ) : null;
  return (
    <div className={cx('working', open && 'open')} role="status">
      {opens && steps?.length ? (
        <StepsLine
          steps={steps}
          agent={agent ?? ''}
          words={words}
          open={open}
          toggle={() => setOpen(!open)}
          live={<WorkingMark size={14} />}
          after={clock}
        />
      ) : (
        <button
          type="button"
          className="stepgroup-head"
          aria-expanded={open}
          disabled={!opens}
          onClick={() => setOpen(!open)}
        >
          <WorkingMark size={small ? 14 : 16} />
          <span className="clip">{words}</span>
          {clock}
          {opens ? <Icon name={open ? 'down' : 'right'} size="sm" /> : null}
        </button>
      )}
      {open && steps?.length && agent ? <StepList steps={steps} agent={agent} /> : null}
      {open && !steps?.length && thinking ? (
        <div className="thinking-now">
          <Prose text={thinking} />
        </div>
      ) : null}
    </div>
  );
}

/** Why what was last sent to the agent didn't go through, under the conversation. */
function Problem({ conversation }: { conversation: Conversation }) {
  return conversation.problem ? (
    <p className="notice problem" role="alert">
      {conversation.problem}
    </p>
  ) : null;
}

/** The entries that were already there when a conversation was first drawn: they don't rise in. Nor do the first to
 *  arrive in one drawn before it was read: they are its history, there all along. */
function useSeen(conversation: Conversation): Set<string> {
  const seen = useRef<Set<string> | null>(null);
  const unread = useRef(conversation.entries.length === 0);
  seen.current ??= new Set(conversation.entries.map((entry) => entry.id));
  if (unread.current && conversation.entries.length) {
    unread.current = false;
    for (const entry of conversation.entries) seen.current.add(entry.id);
  }
  // Entries read from earlier in the log arrive before those seen: they were there all along, so they don't rise.
  const known = seen.current;
  const firstKnown = conversation.entries.findIndex((entry) => known.has(entry.id));
  for (const entry of conversation.entries.slice(0, Math.max(0, firstKnown))) known.add(entry.id);
  return known;
}

/** How long a conversation takes to settle as it opens, in milliseconds. */
const OPENING = 600;

/** Keeps a conversation's view at its end as it grows, gliding after a reply as it is written, until the person
 *  scrolls up; scrolled back to the end, or sent there by `toEnd`, it follows again (`lib/follow.ts`). With no reply
 *  being written the view is put at the end at once, so a conversation opens at its end without scrolling there. A
 *  message the person sends to `agent` sends it there too. Earlier pages read in front leave what is being read where
 *  it was. */
function useStayAtEnd(agent: string, conversation: Conversation, earlier?: () => void) {
  const scroller = useRef<HTMLDivElement>(null);
  const kept = useRef<Following | null>(null);
  // Far from the end, as the person sees it: a way back is offered.
  const [away, setAway] = useState(false);
  const before = useRef<{ first: string | undefined; height: number }>({ first: undefined, height: 0 });
  const asks = useRef(earlier);
  asks.current = earlier;
  const writing = useRef(false);
  writing.current = conversation.working !== null;
  // When the view was made: what grows in its first moments is the conversation settling as it opens (the reply box
  // measured, a block drawn), not a reply, and isn't glided after.
  const made = useRef(0);

  // Before the effect that follows each drawing, so the view is followed from its first one.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const following = follow(view, {
      content: view.firstElementChild as HTMLElement | null,
      // The reply box stands over the conversation's foot, which keeps room as tall as the box at its end.
      sized: [view.parentElement?.querySelector(':scope > .composer')],
      onAway: setAway,
      glides: () => writing.current && performance.now() - made.current > OPENING,
    });
    made.current = performance.now();
    kept.current = following;
    // Near the top, the page before is read, so it is there before the person gets to it.
    const scrolled = () => {
      if (view.scrollTop < view.clientHeight) asks.current?.();
    };
    view.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      view.removeEventListener('scroll', scrolled);
      following.stop();
      kept.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const view = scroller.current;
    const following = kept.current;
    if (!view || !following) return;
    const first = conversation.entries[0]?.id;
    const was = before.current;
    // The first drawing is put at the end at once; after it the end is glided to.
    if (was.first === undefined && following.following) following.toEnd();
    else if (following.following) following.grown();
    // Earlier entries put in front: the place read stays where it was, the new height above it.
    else if (was.first !== undefined && first !== was.first) view.scrollTop += view.scrollHeight - was.height;
    else following.grown();
    before.current = { first, height: view.scrollHeight };
    // The top already in view (a short page, or a tall window): the page before is read without a scroll.
    if (view.scrollTop < view.clientHeight) asks.current?.();
  }, [conversation]);

  // A message the person sends takes the view to its end, wherever they had scrolled to, and it follows again: what
  // they sent is in sight, and so is the reply as it comes. After the effect above, so the end is the one just drawn.
  const sentCount = useStore(sent, (counts) => counts[agent] ?? 0);
  const sentBefore = useRef({ agent, count: sentCount });
  useLayoutEffect(() => {
    const was = sentBefore.current;
    sentBefore.current = { agent, count: sentCount };
    if (was.agent === agent && was.count !== sentCount) kept.current?.toEnd();
  }, [agent, sentCount]);

  const toEnd = () => kept.current?.toEnd();
  return { scroller, away, toEnd };
}

/** Messages sent while the agent was busy. First those handed to the turn that runs, which it reads at its next step:
 *  each can go at once, be taken back into the box to change, or not be sent, until the agent has read it. Then those
 *  kept here, each going as a turn ends: taken back into the box, or not sent. A row names its own text, as the queue
 *  moves under it. */
function Queued({
  agent,
  queued,
  handed,
}: {
  agent: string;
  queued: string[];
  handed: { id: string; text: string }[];
}) {
  const source = useSource();
  // The handed messages being taken back, by id: their rows wait for the answer.
  const [taking, setTaking] = useState<ReadonlySet<string>>(new Set());
  const takeBack = (message: { id: string; text: string }, edit: boolean) => {
    setTaking((now) => new Set(now).add(message.id));
    void (source.takeBack?.(agent, message.id) ?? Promise.resolve(false))
      .catch(() => false)
      .then((taken) => {
        if (!taken) toast('It already read that message.');
        else if (edit) takeBackToDraft(agent, message.text);
      })
      .finally(() =>
        setTaking((now) => {
          const left = new Set(now);
          left.delete(message.id);
          return left;
        }),
      );
  };
  return (
    <>
      {handed.map((message) => {
        const busy = taking.has(message.id);
        return (
          <div className="queued" key={message.id}>
            <span className="grow">
              {setUpLine(message.text) ?? issueLine(message.text) ?? message.text}
              <small>Reads at its next step</small>
            </span>
            {source.sendNow ? (
              <Button kind="quiet" small disabled={busy} onClick={() => source.sendNow?.(agent, message.id)}>
                Send now
              </Button>
            ) : null}
            {source.takeBack ? (
              <>
                <IconButton
                  icon="edit"
                  label="Edit: back in the box to change"
                  small
                  disabled={busy}
                  onClick={() => takeBack(message, true)}
                />
                <IconButton
                  icon="x"
                  label="Don’t send this"
                  small
                  disabled={busy}
                  onClick={() => takeBack(message, false)}
                />
              </>
            ) : null}
          </div>
        );
      })}
      {keyed(queued, (text) => text).map(({ item: text, key }, index) => (
        <div className="queued" key={key}>
          <span className="grow">
            {setUpLine(text) ?? issueLine(text) ?? text}
            <small>Sends when this turn ends</small>
          </span>
          {source.unqueue ? (
            <>
              <IconButton
                icon="edit"
                label="Edit: back in the box to change"
                small
                onClick={() => source.unqueue?.(agent, index, text) && takeBackToDraft(agent, text)}
              />
              <IconButton icon="x" label="Don’t send this" small onClick={() => source.unqueue?.(agent, index, text)} />
            </>
          ) : null}
        </div>
      ))}
    </>
  );
}

/** A whole conversation, on an agent's own page. */
/** Where the person last left each conversation: the last entry they had seen, by agent, kept on this computer. */
const SEEN = 'murmello.seen';
function seenUpTo(agent: string): string | null {
  try {
    return (JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Record<string, string>)[agent] ?? null;
  } catch {
    return null;
  }
}
function keepSeen(agent: string, id: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Record<string, string>;
    localStorage.setItem(SEEN, JSON.stringify({ ...all, [agent]: id }));
  } catch {
    // Kept for this window only.
  }
}
/**
 * Where the "New" line goes: before what came while the person was away from the conversation. Its place is decided
 * once each time they come to it (it is opened, or the window shows again), from the entries there at that moment, so
 * nothing that arrives while they are in it ever goes under the line: neither the agent's reply nor their own
 * message. The line stays while they stay, and goes once they write. What they see counts as seen when they leave
 * (or the window hides).
 */
function useNewSince(agent: string, entries: Entry[]): string | null {
  // Each coming to the conversation: its opening, then each time the window shows again.
  const [coming, setComing] = useState(0);
  const decided = useRef<{ coming: number; first: string | null } | null>(null);
  const latest = useRef<string | null>(null);
  latest.current = entries.findLast(logged)?.id ?? latest.current;
  useEffect(() => {
    const keep = () => {
      if (latest.current) keepSeen(agent, latest.current);
    };
    const shown = () => {
      if (document.visibilityState === 'hidden') keep();
      else setComing((count) => count + 1);
    };
    document.addEventListener('visibilitychange', shown);
    return () => {
      document.removeEventListener('visibilitychange', shown);
      keep();
    };
  }, [agent]);
  // Decided once the conversation has anything to show: one still being read has no entries yet, and those it then
  // shows are what was there while the person was away.
  if (decided.current?.coming !== coming && entries.some(logged))
    decided.current = { coming, first: newAfter(entries, seenUpTo(agent)) };
  const first = decided.current?.coming === coming ? decided.current.first : null;
  return first && stillNew(entries, first) ? first : null;
}

/** What lies below a conversation the person has scrolled away from, which the way back to its end shows: the agent
 *  still answering, something that arrived since they scrolled away, or nothing they haven't seen. */
type Below = 'working' | 'new' | 'nothing';
const toEndWords: Record<Below, string> = {
  working: 'It’s still answering: go to the latest',
  new: 'New below: go to the latest',
  nothing: 'Go to the latest',
};

function useBelow(conversation: Conversation, away: boolean): Below {
  // The last entry there as the person scrolled away: what came after it is new to them.
  const latest = useRef<string | null>(null);
  latest.current = conversation.entries.findLast(logged)?.id ?? null;
  const [leftAt, setLeftAt] = useState<string | null>(null);
  useEffect(() => setLeftAt(away ? latest.current : null), [away]);
  if (conversation.working) return 'working';
  return away && leftAt && newAfter(conversation.entries, leftAt) ? 'new' : 'nothing';
}

export function Chat({ agent, conversation }: { agent: string; conversation: Conversation }) {
  const source = useSource();
  const { scroller, away, toEnd } = useStayAtEnd(
    agent,
    conversation,
    conversation.earlier && !conversation.readingEarlier ? () => source.readEarlier?.(agent) : undefined,
  );
  const old = useSeen(conversation);
  useShowMade(agent, conversation);
  const firstNew = useNewSince(agent, conversation.entries);
  const below = useBelow(conversation, away);
  // While a turn runs, its latest run of steps is drawn as the line of what it is doing, not apart from it.
  const last = conversation.entries.at(-1);
  const live = conversation.working && last?.kind === 'steps' ? last : null;
  // The reply the conversation ends with, once its turn is over: what can be done to it stays shown.
  const final = conversation.working ? undefined : conversation.entries.findLast((entry) => entry.kind === 'say');
  const ends = final?.kind === 'say' && final.last ? final.id : null;
  return (
    <>
      {away ? (
        <button
          type="button"
          className={cx('to-end', below !== 'nothing' && `is-${below}`)}
          aria-label={toEndWords[below]}
          data-tip={toEndWords[below]}
          onClick={toEnd}
        >
          {below === 'working' ? <WorkingMark size={15} /> : null}
          <Icon name="down" />
        </button>
      ) : null}
      <QuoteSelection chat={scroller} agent={agent} />
      <div className="chat" ref={scroller} tabIndex={-1}>
        <div className="thread" role="log" aria-label="Conversation">
          {conversation.earlier ? (
            <p className="notice earlier">
              {conversation.readingEarlier ? 'Reading earlier messages…' : 'Scroll up for earlier messages'}
            </p>
          ) : null}
          {conversation.entries.map((entry) =>
            entry === live ? null : (
              <Fragment key={entry.id}>
                {entry.id === firstNew ? (
                  <div className="new-since" role="separator" aria-label="New since you last looked">
                    <span>New</span>
                  </div>
                ) : null}
                <EntryView entry={entry} agent={agent} fresh={!old.has(entry.id)} ends={entry.id === ends} />
              </Fragment>
            ),
          )}
          {conversation.plan?.length ? <Plan plan={conversation.plan} /> : null}
          <Working conversation={conversation} agent={agent} steps={live?.kind === 'steps' ? live.steps : null} />
          {/* Shown between turns too: subagents in the background run on after the turn that started them ends. */}
          {conversation.subagentsRunning?.length ? (
            <p className="notice subagents-working">
              {conversation.subagentsRunning.length === 1
                ? '1 subagent working'
                : `${conversation.subagentsRunning.length} subagents working`}
            </p>
          ) : null}
          <Problem conversation={conversation} />
          {conversation.queued?.length || conversation.handed?.length ? (
            <Queued agent={agent} queued={conversation.queued ?? []} handed={conversation.handed ?? []} />
          ) : null}
          {conversation.held ? (
            <p className="notice held">
              {conversation.held === 1
                ? 'A message from elsewhere waits, and goes once nothing runs or waits on you'
                : `${conversation.held} messages from elsewhere wait, and go once nothing runs or waits on you`}
            </p>
          ) : null}
          <Asides agent={agent} />
        </div>
      </div>
    </>
  );
}

/** The end of a conversation, where an agent is one of several on the screen: what was last said, anything it asks,
 *  and what it is doing. The steps it took are left to its own page. */
export function Glance({
  agent,
  conversation,
  last = 4,
}: {
  agent: string;
  conversation: Conversation;
  last?: number;
}) {
  const { scroller } = useStayAtEnd(agent, conversation);
  const old = useSeen(conversation);
  const shown = conversation.entries.filter((entry) => entry.kind !== 'steps').slice(-last);
  return (
    <div className="pbody" ref={scroller} role="log" aria-label="The end of the conversation">
      {shown.map((entry) => (
        <EntryView entry={entry} agent={agent} fresh={!old.has(entry.id)} small key={entry.id} />
      ))}
      <Working conversation={conversation} small />
    </div>
  );
}
