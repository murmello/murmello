import { type KeyboardEvent, useState } from 'react';
import { Icon } from '../kit.tsx';
import { shell } from '../lib/shell.ts';
import { webPage } from '../lib/web.ts';
import { useStore } from '../model/store.ts';
import { closeSheet, go, ui } from '../model/ui.ts';
import { asked } from './Machines.tsx';
import { Sheet } from './Sheet.tsx';

function AddMachineForm() {
  const [host, setHost] = useState('');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const ready = Boolean(host.trim()) && !adding;

  const add = () => {
    if (!ready) return;
    setAdding(true);
    void asked(shell()?.machines.add(host.trim(), name.trim())).then((added) => {
      setAdding(false);
      if (!added) return;
      closeSheet();
      go({ screen: 'machines' });
    });
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      add();
    }
  };

  const enter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) add();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the sheet's keys, from the fields inside it, bubble here
    <div className="sheet-in compose-in" onKeyDown={key}>
      <header className="compose-head">
        <h1>Add a machine</h1>
      </header>
      <input
        id="machine-host"
        className="compose-line mono"
        type="text"
        spellCheck={false}
        autoCapitalize="off"
        // biome-ignore lint/a11y/noAutofocus: a sheet or search opened on purpose: the keyboard goes where its typing goes
        autoFocus
        aria-label="How SSH reaches it"
        placeholder="user@host, an SSH alias, or a Tailscale name"
        value={host}
        onChange={(event) => setHost(event.target.value)}
        onKeyDown={enter}
      />
      <div className="tools compose-tools">
        <label className="kv-in">
          <span>Name</span>
          <span className="field sm">
            <input
              id="machine-name"
              type="text"
              maxLength={60}
              placeholder="Named after its host"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={enter}
            />
          </span>
        </label>
        <span className="grow" />
        <button
          type="button"
          className="send"
          aria-label={adding ? 'Adding' : 'Add machine'}
          data-tip={adding ? 'Adding' : 'Add machine'}
          data-keys="↩"
          disabled={!ready}
          onClick={add}
        >
          <Icon name="return" />
        </button>
      </div>
      <div className="compose-more">
        <small>
          Reached over SSH with your own keys. Where it asks for a password you sign in once, and this computer’s key is
          added there. When it has no engine, Murmello installs one in ~/.murmello there and starts it; its agents run
          on while this Mac sleeps.
        </small>
      </div>
    </div>
  );
}

export function AddMachineSheet() {
  const open = useStore(ui, (state) => state.sheet?.kind === 'add-machine');
  const Form = webPage()?.AddMachine;
  return (
    <Sheet open={open} label="Add a machine" className="compose">
      {open ? Form ? <Form done={closeSheet} /> : <AddMachineForm /> : null}
    </Sheet>
  );
}
