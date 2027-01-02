import { useState } from 'react';
import { Button } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { countOf, MOST_AT_FIRST, MOST_CHOICES } from '../model/leads.ts';
import type { Agent } from '../model/types.ts';
import { Ask } from '../screens/Ask.tsx';
import { useSource } from '../world.tsx';

export function TurnOnLeading({ agent, here, close }: { agent: Agent; here: string; close: () => void }) {
  const source = useSource().leads;
  const [most, setMost] = useState(MOST_AT_FIRST);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const turnOn = () => {
    setSending(true);
    setProblem(null);
    source.turnOn(agent.id, most).then(close, (error: unknown) => {
      setSending(false);
      setProblem(error instanceof Error ? error.message : 'It couldn’t be turned on.');
    });
  };
  return (
    <Ask
      title={`Let ${agent.name} lead other agents?`}
      close={close}
      actions={
        <>
          <Button kind="quiet" onClick={close}>
            Cancel
          </Button>
          <Button kind="pri" disabled={sending} onClick={turnOn}>
            {sending ? 'Turning on…' : 'Turn on'}
          </Button>
        </>
      }
    >
      <p className="lede">
        {`It can read, start and message agents on ${here} without asking you, and each one uses your plan or credit.`}
      </p>
      <p className="lede">
        What it starts is always in a sandbox no wider than its own. It can’t answer a question or approve anything.
      </p>
      <div className="sb-most">
        <span>Running at once, at most</span>
        <Picker
          label="Running at once, at most"
          value={String(most)}
          options={MOST_CHOICES.map((each) => ({ id: String(each), name: countOf(each, 'agent') }))}
          onPick={(id) => setMost(Number(id))}
        />
      </div>
      {problem ? (
        <p className="lede warn" role="alert">
          {problem}
        </p>
      ) : null}
    </Ask>
  );
}
