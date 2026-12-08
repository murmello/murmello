import { agentsShown, go, ui } from '../model/ui.ts';

/**
 * What happens to an agent while the person looks elsewhere, said by the system's notifications: it waits for them, or
 * it failed. Said only when the window isn't in front or the agent isn't on screen, and only of what happened in the
 * last minute (a stream resumed after a while replays what it missed). A press on one opens the agent.
 */

/** One of the engine's lifecycle events, as much of it as is said here. */
export type Happened = {
  type: string;
  at?: string;
  agent?: { id: string; name: string };
  what?: string;
  reason?: string | null;
};

const FRESH_MS = 60_000;

function words(event: Happened): string | null {
  if (event.type === 'agent.waiting') {
    if (event.what === 'question') return 'It has a question for you.';
    if (event.what === 'terminal') return 'A shell waits for your input.';
    return 'It wants your OK to go on.';
  }
  if (event.type === 'agent.failed') return event.reason ? `It stopped: ${event.reason}` : 'It stopped with a problem.';
  return null;
}

/** Whether the person sees this agent now. */
function seen(agent: string): boolean {
  if (!document.hasFocus()) return false;
  return agentsShown(ui.get()).includes(agent);
}

export function notifyHappened(event: Happened): void {
  const agent = event.agent;
  const body = words(event);
  if (!agent || !body || seen(agent.id)) return;
  const at = Date.parse(event.at ?? '');
  if (!Number.isNaN(at) && Date.now() - at > FRESH_MS) return;
  if (typeof Notification === 'undefined') return;
  const say = () => {
    // One per agent: a newer one takes the place of the last.
    const note = new Notification(agent.name, { body, tag: agent.id });
    note.onclick = () => {
      window.focus();
      go({ screen: 'agent', agent: agent.id });
    };
  };
  if (Notification.permission === 'granted') say();
  else if (Notification.permission !== 'denied')
    void Notification.requestPermission().then((answer) => answer === 'granted' && say());
}
