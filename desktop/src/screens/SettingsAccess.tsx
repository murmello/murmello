import type { Hook, HookInput } from '@murmello/client';
import { lifecycleEventTypes } from '@murmello/contract';
import { useCallback, useState } from 'react';
import { engineOf } from '../engine/client.ts';
import { Button, cx, IconButton } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';
import { useKept } from '../model/kept.ts';
import { errorWords } from '../model/words.ts';

/** Settings' hooks: the programs this machine's engine runs as agents change. */

const says = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? errorWords(error.code)
    : 'Something went wrong. Try again in a moment.';

/** What each event is, in words. */
const eventWords: Record<(typeof lifecycleEventTypes)[number], string> = {
  'agent.turn.started': 'A turn starts',
  'agent.turn.ended': 'A turn ends',
  'agent.waiting': 'It waits for you',
  'agent.failed': 'It fails',
  'agent.ended': 'It is archived',
};

/** A list read from this machine's engine, kept under a name: it shows as last read while it is read again, and is
 *  read again on demand. Null until there has ever been one. */
function useEngineList<T>(name: string, read: () => Promise<T[]> | undefined): [T[] | null, () => void] {
  const { value, again } = useKept<T[]>(
    name,
    async () => {
      const asked = read();
      // With no engine reached nothing is read, and what was kept stays.
      if (!asked) throw new Error('The engine isn’t reached.');
      return asked.catch((error: unknown) => {
        toast(says(error));
        throw error;
      });
    },
    { lasting: true },
  );
  return [value ?? null, useCallback(() => void again(), [again])];
}

const readHooks = () => engineOf('this')?.hooks();

/** A command as typed: words split at spaces, a quoted part kept whole. */
function splitCommand(typed: string): string[] {
  return [...typed.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');
}
const joinCommand = (command: string[]) => command.map((word) => (/\s/.test(word) ? `"${word}"` : word)).join(' ');

/** The programs the engine runs when something happens to an agent: each on its events, with the event's JSON on its
 *  input. Every change saves the whole list. */
export function Hooks() {
  const [hooks, again] = useEngineList<Hook>('hooks', readHooks);
  const [command, setCommand] = useState('');
  const [on, setOn] = useState<Set<string>>(new Set(['agent.waiting']));
  const ready = splitCommand(command).length > 0 && on.size > 0;

  const save = (next: HookInput[]) =>
    engineOf('this')
      ?.replaceHooks(next)
      .then(again)
      .catch((error: unknown) => toast(says(error)));
  const kept = (hook: Hook): HookInput => ({
    id: hook.id,
    on: hook.on,
    command: hook.command,
    ...(hook.agent ? { agent: hook.agent } : {}),
  });
  const add = () => {
    if (!ready || !hooks) return;
    const events = on.size === lifecycleEventTypes.length ? '*' : ([...on] as Exclude<Hook['on'], '*'>);
    void save([...hooks.map(kept), { on: events, command: splitCommand(command) }])?.then(() => setCommand(''));
  };
  const flip = (event: string) => {
    const next = new Set(on);
    if (next.has(event)) next.delete(event);
    else next.add(event);
    setOn(next);
  };

  return (
    <>
      <p className="lede">
        A hook runs a program of yours when something happens to an agent, with what happened as JSON on its input: to
        post to a chat, play a sound or log it.
      </p>
      <ul className="list rows form">
        {hooks === null ? <li className="quiet">Reading…</li> : null}
        {hooks?.length === 0 ? <li className="quiet">No hooks yet.</li> : null}
        {hooks?.map((hook) => (
          <li key={hook.id}>
            <span className="grow said">
              <b className="mono clip">{joinCommand(hook.command)}</b>
              <small>
                {hook.on === '*' ? 'Anything that happens' : hook.on.map((event) => eventWords[event]).join(', ')}
                {hook.agent ? ` · only ${hook.agent}` : ''}
              </small>
            </span>
            <IconButton
              icon="x"
              label="Delete this hook"
              onClick={() => void save(hooks.filter((each) => each.id !== hook.id).map(kept))}
            />
          </li>
        ))}
      </ul>
      <h6>New hook</h6>
      <ul className="list rows form">
        <li className="wrap">
          <span className="k">When</span>
          <div className="checks">
            {lifecycleEventTypes.map((event) => (
              <button
                type="button"
                key={event}
                className={cx('chip pick', on.has(event) && 'on')}
                aria-pressed={on.has(event)}
                onClick={() => flip(event)}
              >
                {eventWords[event]}
              </button>
            ))}
          </div>
        </li>
        <li>
          <label className="k" htmlFor="hook-command">
            Run
          </label>
          <div className="field sm mono">
            <input
              id="hook-command"
              type="text"
              spellCheck={false}
              placeholder="say “An agent needs you”"
              value={command}
              onChange={(event) => setCommand(event.target.value)}
            />
          </div>
        </li>
        <li>
          <span className="k" />
          <span className="grow" />
          <Button kind="pri" small disabled={!ready} onClick={add}>
            Add hook
          </Button>
        </li>
      </ul>
    </>
  );
}
