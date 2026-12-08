import { useState } from 'react';
import { Icon } from '../kit.tsx';
import type { Agent } from '../model/types.ts';
import { useSource } from '../world.tsx';

/** The one-line reply box under an agent that is one of several on the screen. Return sends. */
export function MiniReply({ agent }: { agent: Agent }) {
  const source = useSource();
  const [text, setText] = useState('');
  const ready = text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    source.send(agent.id, text);
    setText('');
  };
  return (
    <div className="mini">
      <input
        type="text"
        value={text}
        placeholder={`Reply to ${agent.name}`}
        aria-label={`Reply to ${agent.name}`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) send();
        }}
      />
      <button type="button" className="send" aria-label={`Send to ${agent.name}`} disabled={!ready} onClick={send}>
        <Icon name="return" />
      </button>
    </div>
  );
}
