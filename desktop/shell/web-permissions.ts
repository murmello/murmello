import type { Session, WebContents } from 'electron';
import type { PageAsk, PageWant } from './bridge.ts';

interface Waiting {
  ask: PageAsk;
  page: WebContents;
  store: Session;
  answers: ((allowed: boolean) => void)[];
}

const FREE = new Set(['fullscreen', 'clipboard-sanitized-write']);
const ASKED: Record<string, PageWant> = {
  geolocation: 'location',
  'geolocation-approximate': 'location',
  notifications: 'notifications',
  'clipboard-read': 'clipboard',
};
const MEDIA: Record<string, PageWant> = { video: 'camera', audio: 'microphone' };

function originOf(url: string | undefined): string | null {
  try {
    const { origin, protocol } = new URL(url ?? '');
    return protocol === 'http:' || protocol === 'https:' ? origin : null;
  } catch {
    return null;
  }
}

export class WebPermissions {
  private readonly guarded = new WeakSet<Session>();
  private allowed = new WeakMap<Session, Set<string>>();
  private readonly refused = new WeakMap<WebContents, Set<string>>();
  private readonly watched = new WeakSet<WebContents>();
  private readonly waiting = new Map<number, Waiting>();
  private last = 0;

  constructor(
    private readonly tell: (page: WebContents, asks: PageAsk[]) => void,
    private readonly system: (want: PageWant) => Promise<boolean>,
  ) {}

  guard(store: Session): void {
    if (this.guarded.has(store)) return;
    this.guarded.add(store);
    store.setPermissionCheckHandler((_page, permission, requesting, details) => {
      if (FREE.has(permission)) return true;
      const want = permission === 'media' ? MEDIA[details.mediaType ?? ''] : ASKED[permission];
      const origin = originOf(requesting);
      return want !== undefined && origin !== null && this.has(store, origin, want);
    });
    store.setPermissionRequestHandler((page, permission, answer, details) => {
      if (FREE.has(permission)) return answer(true);
      const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
      const named = permission === 'media' ? types.map((type) => MEDIA[type]) : [ASKED[permission]];
      const wants = named.filter((want) => want !== undefined);
      const origin = originOf(details.requestingUrl);
      if (!origin || !wants.length || wants.length !== named.length) return answer(false);
      this.ask(store, page, origin, wants, answer);
    });
  }

  async answer(id: unknown, allow: unknown): Promise<boolean> {
    const waiting = typeof id === 'number' ? this.waiting.get(id) : undefined;
    if (!waiting) return true;
    const { ask, page, store } = waiting;
    let given = true;
    if (allow === true) for (const want of ask.wants) given &&= await this.system(want);
    if (this.waiting.get(ask.id) !== waiting) return true;
    const allowed = allow === true && given;
    const into = allowed ? this.allowedIn(store) : this.refusedOn(page);
    for (const want of ask.wants) into.add(`${ask.origin} ${want}`);
    this.settle(waiting, allowed);
    this.show(page);
    return given;
  }

  forget(stores: Session[]): void {
    for (const store of stores) this.allowed.delete(store);
  }

  private has(store: Session, origin: string, want: PageWant): boolean {
    return this.allowed.get(store)?.has(`${origin} ${want}`) ?? false;
  }

  private allowedIn(store: Session): Set<string> {
    const now = this.allowed.get(store) ?? new Set();
    this.allowed.set(store, now);
    return now;
  }

  private refusedOn(page: WebContents): Set<string> {
    const now = this.refused.get(page) ?? new Set();
    this.refused.set(page, now);
    return now;
  }

  private ask(
    store: Session,
    page: WebContents,
    origin: string,
    wants: PageWant[],
    answer: (allowed: boolean) => void,
  ): void {
    const left = wants.filter((want) => !this.has(store, origin, want));
    if (!left.length || left.some((want) => this.refusedOn(page).has(`${origin} ${want}`))) {
      answer(!left.length);
      return;
    }
    const same = [...this.waiting.values()].find(
      (each) => each.page === page && each.ask.origin === origin && each.ask.wants.join() === left.join(),
    );
    if (same) {
      same.answers.push(answer);
      return;
    }
    this.watch(page);
    this.last += 1;
    const top = originOf(page.getURL());
    const ask = { id: this.last, origin, within: top && top !== origin ? top : null, wants: left };
    this.waiting.set(ask.id, { ask, page, store, answers: [answer] });
    this.show(page);
  }

  private watch(page: WebContents): void {
    if (this.watched.has(page)) return;
    this.watched.add(page);
    const left = () => {
      this.refused.delete(page);
      for (const waiting of [...this.waiting.values()]) if (waiting.page === page) this.settle(waiting, false);
      this.show(page);
    };
    page.on('did-navigate', left);
    page.once('destroyed', left);
  }

  private settle(waiting: Waiting, allowed: boolean): void {
    this.waiting.delete(waiting.ask.id);
    for (const answer of waiting.answers) answer(allowed);
  }

  private show(page: WebContents): void {
    if (page.isDestroyed()) return;
    this.tell(
      page,
      [...this.waiting.values()].filter((each) => each.page === page).map((each) => each.ask),
    );
  }
}
