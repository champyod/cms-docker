import { describe, expect, it } from 'vitest';

import {
  DRAFT_PREFIX,
  DRAFT_TTL_MS,
  SESSION_EXPIRED_EVENT,
  createAuthCoordinator,
  sanitizeDraftData,
  sanitizeNextPath,
  type AuthCoordinatorDeps,
} from '@/lib/auth/authCoordinator';

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function serialLocks(): AuthCoordinatorDeps['locks'] {
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    request: <T,>(name: string, callback: (lock: unknown) => T | Promise<T>): Promise<T> => {
      const previous = tails.get(name) ?? Promise.resolve();
      const run = previous.then(() => callback({ name }));
      tails.set(
        name,
        run.catch(() => undefined),
      );
      return run;
    },
  };
  return locks as unknown as AuthCoordinatorDeps['locks'];
}

interface TabOptions {
  readonly storage?: Storage;
  readonly sharedStorage?: Storage;
  readonly fetch?: AuthCoordinatorDeps['fetch'];
  readonly now?: () => number;
  readonly pathname?: () => string;
  readonly navigate?: (url: string) => void;
  readonly locks?: AuthCoordinatorDeps['locks'];
  readonly eventTarget?: AuthCoordinatorDeps['eventTarget'];
}

function tab(options: TabOptions = {}) {
  const navigations: string[] = [];
  const events: Event[] = [];
  const coordinator = createAuthCoordinator({
    fetch: options.fetch ?? (async () => new Response('{}', { status: 200 })),
    now: options.now ?? (() => 1_000_000),
    storage: options.storage ?? new MemoryStorage(),
    sharedStorage: options.sharedStorage ?? new MemoryStorage(),
    locks: options.locks === undefined ? serialLocks() : options.locks,
    navigate: options.navigate ?? ((url) => navigations.push(url)),
    eventTarget: options.eventTarget ?? {
      dispatchEvent: (event: Event) => {
        events.push(event);
        return true;
      },
    },
    pathname: options.pathname ?? (() => '/en/users'),
    channelFactory: () => null,
  });
  return { coordinator, navigations, events };
}

describe('the rotating-session coordinator', () => {
  it('fires one refresh across concurrent tabs', async () => {
    const shared = new MemoryStorage();
    const locks = serialLocks();
    const fetched: string[] = [];
    const fetchFake: AuthCoordinatorDeps['fetch'] = async (url) => {
      fetched.push(url);
      return new Response('{}', { status: 200 });
    };
    const first = tab({ sharedStorage: shared, fetch: fetchFake, locks });
    const second = tab({ sharedStorage: shared, fetch: fetchFake, locks });

    const [one, two] = await Promise.all([first.coordinator.handleUnauthorized(), second.coordinator.handleUnauthorized()]);

    expect(one.refreshed).toBe(true);
    expect(two.refreshed).toBe(true);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].endsWith('/api/auth/refresh')).toBe(true);
    expect(first.navigations).toEqual([]);
    expect(second.navigations).toEqual([]);
  });

  it('redirects once with the validated next path when the refresh is refused', async () => {
    const fetchFake: AuthCoordinatorDeps['fetch'] = async () => new Response('{"code":"session_expired"}', { status: 401 });
    const { coordinator, navigations, events } = tab({ fetch: fetchFake, pathname: () => '/en/users' });

    const outcome = await coordinator.handleUnauthorized();

    expect(outcome.refreshed).toBe(false);
    expect(navigations).toEqual(['/en/auth/login?next=%2Fen%2Fusers']);
    const event = events[0] as CustomEvent<{ handled?: boolean; loginUrl?: string }>;
    expect(event.type).toBe(SESSION_EXPIRED_EVENT);
    expect(event.detail.handled).toBe(true);
    expect(event.detail.loginUrl).toBe('/en/auth/login?next=%2Fen%2Fusers');
  });

  it('refuses an open redirect in the next path', () => {
    expect(sanitizeNextPath('/en/users?page=2')).toBe('/en/users?page=2');
    expect(sanitizeNextPath('https://evil.example')).toBeNull();
    expect(sanitizeNextPath('//evil.example')).toBeNull();
    expect(sanitizeNextPath('/\\evil.example')).toBeNull();
    expect(sanitizeNextPath('/en/auth/login')).toBeNull();
    expect(sanitizeNextPath(null)).toBeNull();
  });

  it('keeps a draft for its own admin until the TTL expires', () => {
    let now = 5_000_000;
    const storage = new MemoryStorage();
    const { coordinator } = tab({ storage, now: () => now, pathname: () => '/en/users/1/edit' });
    coordinator.setPrincipal('admin-1');

    const file = new File(['secret'], 'key.txt');
    const saved = coordinator.saveDraft('user-edit', {
      username: 'someone',
      password: 'hunter2',
      nested: { token: 'abc', apiKey: 'k', keep: 1 },
      when: new Date('2026-12-25T00:00:00.000Z'),
      file,
    });

    expect(saved).toBe(true);
    const draft = coordinator.readDraft('user-edit');
    expect(draft?.adminId).toBe('admin-1');
    expect(draft?.route).toBe('/en/users/1/edit');
    expect(draft?.data).toEqual({
      username: 'someone',
      nested: { keep: 1 },
      when: '2026-12-25T00:00:00.000Z',
    });

    now += DRAFT_TTL_MS + 1;
    expect(coordinator.readDraft('user-edit')).toBeNull();
    expect(storage.getItem(`${DRAFT_PREFIX}user-edit`)).toBeNull();
  });

  it('scrubs a draft when the principal changes and refuses without one', () => {
    const storage = new MemoryStorage();
    const { coordinator } = tab({ storage });
    expect(coordinator.saveDraft('form', { a: 1 })).toBe(false);

    coordinator.setPrincipal('admin-1');
    coordinator.saveDraft('form', { a: 1 });
    coordinator.setPrincipal('admin-2');
    expect(coordinator.readDraft('form')).toBeNull();
    expect(coordinator.saveDraft('form', { a: 2 })).toBe(true);

    coordinator.setPrincipal(null);
    expect(coordinator.readDraft('form')).toBeNull();
    expect(storage.length).toBe(0);
  });

  it('strips credentials and files at any depth', () => {
    const cleaned = sanitizeDraftData({
      name: 'ok',
      password: 'no',
      secret: 'no',
      accessToken: 'no',
      apiKey: 'no',
      authorization: 'no',
      list: [{ credential: 'no', keep: true }],
      blob: new Blob(['no']),
    });
    expect(cleaned).toEqual({ name: 'ok', list: [{ keep: true }] });
  });

  it('reads a draft for the principal the caller names before its own effect has run', () => {
    const storage = new MemoryStorage();
    const writer = tab({ storage }).coordinator;
    writer.setPrincipal('admin-1');
    writer.saveDraft('note', { text: 'kept' });

    const reader = tab({ storage }).coordinator;
    expect(reader.readDraft('note', 'admin-1')?.data).toEqual({ text: 'kept' });
    expect(reader.readDraft('note')).toBeNull();
  });

  it('keeps the same admin draft across a 401 redirect to login and a fresh login coordinator', async () => {
    const storage = new MemoryStorage();
    const writer = tab({ storage }).coordinator;
    writer.setPrincipal('admin-1');
    writer.saveDraft('profile', { name: 'Ada' });

    const fetchFake: AuthCoordinatorDeps['fetch'] = async () => new Response('{"code":"session_expired"}', { status: 401 });
    const expired = tab({ storage, fetch: fetchFake, pathname: () => '/en/users' });
    await expired.coordinator.handleUnauthorized();

    expect(expired.navigations).toEqual(['/en/auth/login?next=%2Fen%2Fusers']);
    const reLogin = tab({ storage });
    reLogin.coordinator.setPrincipal('admin-1');
    expect(reLogin.coordinator.readDraft('profile')?.data).toEqual({ name: 'Ada' });

    const otherAdmin = tab({ storage });
    otherAdmin.coordinator.setPrincipal('admin-2');
    expect(otherAdmin.coordinator.readDraft('profile')).toBeNull();
  });

  it('stores a pending action apart from drafts, scrubs its secrets and never replays it', () => {
    const storage = new MemoryStorage();
    const { coordinator } = tab({ storage });
    coordinator.setPrincipal('admin-1');

    expect(coordinator.readPendingAction('team-save')).toBeNull();
    expect(
      coordinator.savePendingAction('team-save', {
        label: 'Save Team Alpha',
        description: 'Interrupted edit',
        data: { name: 'Team Alpha', secret: 'x' },
      }),
    ).toBe(true);

    expect(coordinator.readPendingAction('team-save')?.data).toEqual({
      label: 'Save Team Alpha',
      description: 'Interrupted edit',
      data: { name: 'Team Alpha' },
    });
    expect(coordinator.readDraft('team-save')).toBeNull();

    coordinator.clearPendingAction('team-save');
    expect(coordinator.readPendingAction('team-save')).toBeNull();

    coordinator.savePendingAction('team-save', { label: 'Save', data: {} });
    coordinator.setPrincipal('admin-2');
    expect(coordinator.readPendingAction('team-save')).toBeNull();
  });
});
