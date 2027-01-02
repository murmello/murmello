import { agentsShown, go, ui } from '../model/ui.ts';

export type Happened = {
  type: string;
  at?: string;
  agent?: { id: string; name: string };
  what?: string;
  reason?: string | null;
  egress?: { host: string };
  repository?: { asked: string };
};

const FRESH_MS = 60_000;

function words(event: Happened): string | null {
  if (event.type === 'agent.waiting') {
    if (event.what === 'question') return 'It has a question for you.';
    if (event.what === 'terminal') return 'A shell waits for your input.';
    if (event.repository) return `It asks for the repository ${event.repository.asked}.`;
    if (event.egress) return `It wants to reach ${event.egress.host}.`;
    return 'It wants your OK to go on.';
  }
  if (event.type === 'agent.turn.ended') return event.reason ? `Its turn failed: ${event.reason}` : 'Its turn failed.';
  if (event.type === 'agent.failed') return event.reason ? `It stopped: ${event.reason}` : 'It stopped with a problem.';
  return null;
}

function seen(agent: string): boolean {
  if (!document.hasFocus()) return false;
  return agentsShown(ui.get()).includes(agent);
}

export function notifyHappened(event: Happened): void {
  const agent = event.agent;
  const body = words(event);
  if (!agent || !body || (!event.egress && !event.repository && seen(agent.id))) return;
  const at = Date.parse(event.at ?? '');
  if (!Number.isNaN(at) && Date.now() - at > FRESH_MS) return;
  if (typeof Notification === 'undefined') return;
  const say = () => {
    const note = new Notification(agent.name, { body, tag: agent.id });
    note.onclick = () => {
      window.focus();
      go(event.egress || event.repository ? { screen: 'needs-you' } : { screen: 'agent', agent: agent.id });
    };
  };
  if (Notification.permission === 'granted') say();
  else if (Notification.permission !== 'denied')
    void Notification.requestPermission().then((answer) => answer === 'granted' && say());
}
