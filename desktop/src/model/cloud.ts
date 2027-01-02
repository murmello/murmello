export interface Joined {
  name: string;
  url: string;
  account: string | null;
  state: 'connecting' | 'connected' | 'held' | 'removed' | 'replaced';
  problem: string | null;
}

export interface Tunnel {
  joined: Joined | null;
  held: boolean;
}

export interface Limits {
  ceiling: { sandbox: 'off' | 'standard' | 'read-only'; hosts: string[] | null; setup: boolean } | null;
  organization: string | null;
  left: boolean;
  problem: string | null;
}

export class CloudProblem extends Error {
  readonly unreachable: boolean;
  constructor(code: string, reason: string | null) {
    super(joinWords(code, reason));
    this.unreachable = code === 'relay_unreachable';
  }
}

const PREFIX = 'mmj1.';

export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export const codeIn = (pasted: string): string => /mmj1\.[\w-]+/.exec(pasted)?.[0] ?? pasted.trim();

export function codeHost(code: string): string | null {
  const text = codeIn(code);
  if (!text.startsWith(PREFIX)) return null;
  try {
    const said: unknown = JSON.parse(atob(text.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')));
    const url = said && typeof said === 'object' && 'url' in said ? said.url : null;
    return typeof url === 'string' ? new URL(url).host : null;
  } catch {
    return null;
  }
}

const sentence = (words: string) => {
  const text = words.trim().replace(/\.$/, '');
  return /^[a-z]+('[a-z]+)?\s/.test(text) ? `${text[0]!.toUpperCase()}${text.slice(1)}.` : text && `${text}.`;
};

export function joinWords(code: string, reason: string | null): string {
  switch (code) {
    case 'token_invalid':
      return 'That isn’t a whole join code. Copy all of it, then paste it again.';
    case 'token_used':
      return 'That code was used already, is too old or was taken back. Make a new one.';
    case 'already_joined':
      return 'This computer is connected already. Leave first to use another code.';
    case 'relay_unreachable':
      return `Murmello Cloud couldn’t be reached. ${sentence(reason ?? '')}`.trim();
    case 'relay_refused':
      return `Murmello Cloud refused this computer. ${sentence(reason ?? '')}`.trim();
    case 'engine_unreachable':
      return 'The engine on this computer isn’t reached.';
    case 'not_found':
      return 'The engine on this computer is too old for this. Update Murmello.';
    case 'invalid_request':
      return 'That name can’t be used. Choose one of up to 100 characters.';
    default:
      return 'Something went wrong. Try again in a moment.';
  }
}

export function problemWords({ state, problem }: Joined): string | null {
  switch (state) {
    case 'connected':
      return null;
    case 'held':
      return 'You hold the connection closed, so your other devices can’t reach it. It connects again when the engine restarts.';
    case 'removed':
      return 'It was removed in Murmello Cloud. Leave, then connect with a new code.';
    case 'replaced':
      return 'Another computer connected with the same keys, such as a copy of this one. Leave, then connect with a new code.';
    default:
      return problem ? `${sentence(problem)} It keeps trying.` : 'Your other devices can reach it once this is done.';
  }
}

export const sandboxLimit: Record<'standard' | 'read-only', string> = {
  standard: 'Every agent runs in a sandbox',
  'read-only': 'Every agent runs in a read-only sandbox',
};
