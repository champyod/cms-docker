import { withBasePath } from '@/lib/base-path';

/**
 * The rotating-session coordinator: one refresh per rotation across every tab, a sanitized draft
 * registry bound to the signed-in admin, and the single place a dead session turns into a login
 * redirect.
 *
 * Why one module owns all three: a refresh that lands in two tabs at once trips the backend's
 * replay detector and revokes the whole session family, and the draft can only be trusted when it
 * was written by the same admin and has not expired.
 */

export const AUTH_REFRESH_LOCK = 'cms_auth_refresh';
export const AUTH_CHANNEL_NAME = 'cms_auth';
export const SESSION_EXPIRED_EVENT = 'cms-authentication-expired';
export const DRAFT_TTL_MS = 15 * 60 * 1000;
export const DRAFT_PREFIX = 'cms.draft:';
export const PENDING_PREFIX = 'cms.pending:';

const ROTATION_STORAGE_KEY = 'cms_auth_rotated_at';
const REFRESH_FAILED_STORAGE_KEY = 'cms_auth_refresh_failed_at';
const ROTATION_SHARE_WINDOW_MS = 10_000;
const REFRESH_FAILURE_WINDOW_MS = 5_000;
const REFRESH_TIMEOUT_MS = 10_000;
const REFRESH_PATH = '/api/auth/refresh';
const SECRET_KEY_PATTERN = /(pass(word|phrase)?|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|credential|authorization)/i;
const LOCALE_PATTERN = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const LOGIN_ROUTE_PATTERN = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?auth\/login(?:\/|$)/;

export interface DraftPayload<T = unknown> {
  readonly adminId: string;
  readonly savedAt: number;
  readonly expiresAt: number;
  readonly route: string;
  readonly data: T;
}

/** A write the admin started but the session interrupted; it is only ever resumed by a click. */
export interface PendingAction<T = unknown> {
  readonly label: string;
  readonly description?: string;
  readonly data: T;
}

export interface RefreshOutcome {
  readonly refreshed: boolean;
}

export interface AuthCoordinator {
  setPrincipal(adminId: string | null): void;
  refreshSession(): Promise<RefreshOutcome>;
  handleUnauthorized(): Promise<RefreshOutcome>;
  expireSession(): void;
  saveDraft(key: string, data: unknown, route?: string): boolean;
  readDraft<T = unknown>(key: string, forAdminId?: string): DraftPayload<T> | null;
  clearDraft(key: string): void;
  clearDrafts(): void;
  savePendingAction(key: string, action: PendingAction, route?: string): boolean;
  readPendingAction<T = unknown>(key: string, forAdminId?: string): DraftPayload<PendingAction<T>> | null;
  clearPendingAction(key: string): void;
  clearPendingActions(): void;
  loginUrl(nextPath?: string | null): string;
}

interface BroadcastMessage {
  readonly kind: 'session_refreshed' | 'session_expired';
  readonly at: number;
}

interface MinimalChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
}

export interface AuthCoordinatorDeps {
  fetch?: (input: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
  storage?: Storage | null;
  sharedStorage?: Storage | null;
  locks?: Pick<LockManager, 'request'> | null;
  navigate?: (url: string) => void;
  eventTarget?: Pick<Window, 'dispatchEvent'> | null;
  pathname?: () => string;
  channelFactory?: (name: string) => MinimalChannel | null;
}

function safeStorage(resolve: () => Storage): Storage | null {
  try {
    return resolve();
  } catch {
    return null;
  }
}

function readRotationStamp(storage: Storage | null): number {
  if (!storage) return 0;
  const raw = storage.getItem(ROTATION_STORAGE_KEY);
  if (raw === null) return 0;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

function writeRotationStamp(storage: Storage | null, at: number): void {
  try {
    storage?.setItem(ROTATION_STORAGE_KEY, String(at));
  } catch {
    // A storage refusal only costs the cross-tab short-circuit, never the session.
  }
}

function readStamp(storage: Storage | null, key: string): number {
  if (!storage) return 0;
  const raw = storage.getItem(key);
  if (raw === null) return 0;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

function writeStamp(storage: Storage | null, key: string, at: number): void {
  try {
    storage?.setItem(key, String(at));
  } catch {
    // Same as the rotation stamp: losing the short-circuit never fails the session itself.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Strips the fields a draft must never hold: credentials, tokens, keys, and file objects.
 * The policy is structural rather than per-form so a new field cannot forget to opt out.
 */
export function sanitizeDraftData(value: unknown, seen: WeakSet<object> = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  if (typeof File !== 'undefined' && value instanceof File) return undefined;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return undefined;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return undefined;
  if (seen.has(value)) return undefined;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => sanitizeDraftData(item, seen));
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(key)) continue;
      const sanitized = sanitizeDraftData(entry, seen);
      if (sanitized !== undefined) clean[key] = sanitized;
    }
    return clean;
  } finally {
    seen.delete(value);
  }
}

export function sanitizeNextPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || value === '') return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.includes('\\') || value.includes('://') || /[\u0000-\u001f]/.test(value)) return null;
  if (LOGIN_ROUTE_PATTERN.test(value)) return null;
  return value;
}

export function localeOfPathname(pathname: string): string {
  const segment = pathname.split('/')[1] ?? '';
  return LOCALE_PATTERN.test(segment) ? segment : 'en';
}

function isDraftPayload(value: unknown): value is DraftPayload {
  if (!isRecord(value)) return false;
  return (
    typeof value.adminId === 'string' &&
    typeof value.savedAt === 'number' &&
    typeof value.expiresAt === 'number' &&
    typeof value.route === 'string' &&
    'data' in value
  );
}

function isBroadcastMessage(value: unknown): value is BroadcastMessage {
  if (!isRecord(value)) return false;
  return (value.kind === 'session_refreshed' || value.kind === 'session_expired') && typeof value.at === 'number';
}

export function createAuthCoordinator(deps: AuthCoordinatorDeps = {}): AuthCoordinator {
  const now = deps.now ?? (() => Date.now());
  const fetchImpl = deps.fetch ?? ((input: string, init: RequestInit) => globalThis.fetch(input, init));
  const sessionStore = (): Storage | null =>
    deps.storage !== undefined ? deps.storage : safeStorage(() => window.sessionStorage);
  const sharedStore = (): Storage | null =>
    deps.sharedStorage !== undefined ? deps.sharedStorage : safeStorage(() => window.localStorage);
  const target = (): Pick<Window, 'dispatchEvent'> | null =>
    deps.eventTarget !== undefined ? deps.eventTarget : typeof window !== 'undefined' ? window : null;

  let principal: string | null = null;
  let inFlight: Promise<{ refreshed: boolean; terminal: boolean }> | null = null;
  let expiring = false;
  let channel: MinimalChannel | null | undefined;

  const pathname = (): string =>
    deps.pathname !== undefined ? deps.pathname() : typeof window !== 'undefined' ? window.location.pathname : '/';

  function currentRoute(): string {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    return `${pathname()}${search}`;
  }

  function navigateTo(url: string): void {
    if (deps.navigate) {
      deps.navigate(url);
      return;
    }
    if (typeof window !== 'undefined') window.location.assign(url);
  }

  function loginUrlFor(nextPath?: string | null): string {
    const base = `/${localeOfPathname(pathname())}/auth/login`;
    const next = sanitizeNextPath(nextPath);
    return withBasePath(next === null ? base : `${base}?next=${encodeURIComponent(next)}`);
  }

  function messageChannel(): MinimalChannel | null {
    if (channel !== undefined) return channel;
    if (deps.channelFactory) {
      channel = deps.channelFactory(AUTH_CHANNEL_NAME);
    } else if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    } else {
      channel = null;
    }
    if (channel) {
      const local = channel;
      local.addEventListener('message', (event) => {
        if (isBroadcastMessage(event.data) && event.data.kind === 'session_expired') {
          expireSession(false);
        }
      });
    }
    return channel;
  }

  function broadcast(message: BroadcastMessage): void {
    try {
      messageChannel()?.postMessage(message);
    } catch {
      // A closed channel is not a reason to fail the request that triggered the broadcast.
    }
  }

  function readStored<T>(prefix: string, key: string, forAdminId?: string): DraftPayload<T> | null {
    const storage = sessionStore();
    if (!storage) return null;
    const raw = storage.getItem(prefix + key);
    if (raw === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      storage.removeItem(prefix + key);
      return null;
    }
    if (!isDraftPayload(parsed)) {
      storage.removeItem(prefix + key);
      return null;
    }
    const expected = forAdminId ?? principal;
    if (expected === null || parsed.adminId !== expected || parsed.expiresAt <= now()) {
      storage.removeItem(prefix + key);
      return null;
    }
    return parsed as DraftPayload<T>;
  }

  function writeStored(prefix: string, key: string, data: unknown, route?: string): boolean {
    const storage = sessionStore();
    if (!storage || principal === null) return false;
    const savedAt = now();
    const payload: DraftPayload = {
      adminId: principal,
      savedAt,
      expiresAt: savedAt + DRAFT_TTL_MS,
      route: route ?? currentRoute(),
      data: sanitizeDraftData(data),
    };
    try {
      storage.setItem(prefix + key, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function readDraft<T>(key: string, forAdminId?: string): DraftPayload<T> | null {
    return readStored<T>(DRAFT_PREFIX, key, forAdminId);
  }

  function saveDraft(key: string, data: unknown, route?: string): boolean {
    return writeStored(DRAFT_PREFIX, key, data, route);
  }

  function readPendingAction<T>(key: string, forAdminId?: string): DraftPayload<PendingAction<T>> | null {
    return readStored<PendingAction<T>>(PENDING_PREFIX, key, forAdminId);
  }

  function savePendingAction(key: string, action: PendingAction, route?: string): boolean {
    return writeStored(PENDING_PREFIX, key, action, route);
  }

  function storedKeys(storage: Storage): string[] {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(DRAFT_PREFIX) || key?.startsWith(PENDING_PREFIX)) keys.push(key);
    }
    return keys;
  }

  function clearDrafts(): void {
    const storage = sessionStore();
    if (!storage) return;
    for (const key of storedKeys(storage)) {
      if (key.startsWith(DRAFT_PREFIX)) storage.removeItem(key);
    }
  }

  function clearPendingActions(): void {
    const storage = sessionStore();
    if (!storage) return;
    for (const key of storedKeys(storage)) {
      if (key.startsWith(PENDING_PREFIX)) storage.removeItem(key);
    }
  }

  function clearDraft(key: string): void {
    sessionStore()?.removeItem(DRAFT_PREFIX + key);
  }

  function clearPendingAction(key: string): void {
    sessionStore()?.removeItem(PENDING_PREFIX + key);
  }

  function scrubStored(adminId: string | null): void {
    const storage = sessionStore();
    if (!storage) return;
    const cutoff = now();
    for (const storageKey of storedKeys(storage)) {
      const raw = storage.getItem(storageKey);
      if (raw === null) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        storage.removeItem(storageKey);
        continue;
      }
      if (!isDraftPayload(parsed) || parsed.expiresAt <= cutoff || parsed.adminId !== adminId) {
        storage.removeItem(storageKey);
      }
    }
  }

  function setPrincipal(adminId: string | null): void {
    if (adminId === principal) return;
    const storage = sessionStore();
    if (adminId === null) {
      scrubStored(null);
    } else if (storage) {
      scrubStored(adminId);
    }
    principal = adminId;
  }

  function performRefresh(): Promise<{ refreshed: boolean; terminal: boolean }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
    return fetchImpl(withBasePath(REFRESH_PATH), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          const terminal = response.status === 401 || response.status === 403;
          if (terminal) writeStamp(sharedStore(), REFRESH_FAILED_STORAGE_KEY, now());
          return { refreshed: false, terminal };
        }
        sharedStore()?.removeItem(REFRESH_FAILED_STORAGE_KEY);
        writeRotationStamp(sharedStore(), now());
        broadcast({ kind: 'session_refreshed', at: now() });
        return { refreshed: true, terminal: false };
      })
      .catch((): { refreshed: boolean; terminal: boolean } => ({ refreshed: false, terminal: false }))
      .finally(() => clearTimeout(timer));
  }

  function withRefreshLock(run: () => Promise<{ refreshed: boolean; terminal: boolean }>): Promise<{ refreshed: boolean; terminal: boolean }> {
    const locks = deps.locks !== undefined ? deps.locks : typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks) return run();
    return locks
      .request(AUTH_REFRESH_LOCK, async () => {
        const shared = sharedStore();
        const stamp = readRotationStamp(shared);
        if (stamp > 0 && now() - stamp <= ROTATION_SHARE_WINDOW_MS) return { refreshed: true, terminal: false };
        const failed = readStamp(shared, REFRESH_FAILED_STORAGE_KEY);
        if (failed > 0 && now() - failed <= REFRESH_FAILURE_WINDOW_MS) return { refreshed: false, terminal: true };
        return run();
      })
      .then((outcome) => outcome ?? { refreshed: false, terminal: false });
  }

  function refreshSession(): Promise<RefreshOutcome> {
    if (!inFlight) {
      inFlight = withRefreshLock(performRefresh).finally(() => {
        inFlight = null;
      });
    }
    return inFlight.then((outcome) => ({ refreshed: outcome.refreshed }));
  }

  async function handleUnauthorized(): Promise<RefreshOutcome> {
    const outcome = await refreshSession();
    if (!outcome.refreshed) expireSession(true);
    return outcome;
  }

  function expireSession(broadcastToPeers = true): void {
    if (expiring) return;
    expiring = true;
    const url = loginUrlFor(currentRoute());
    if (broadcastToPeers) broadcast({ kind: 'session_expired', at: now() });
    target()?.dispatchEvent(
      new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { handled: true, loginUrl: url } }),
    );
    navigateTo(url);
  }

  return {
    setPrincipal,
    refreshSession,
    handleUnauthorized,
    expireSession: () => expireSession(true),
    saveDraft,
    readDraft,
    clearDraft,
    clearDrafts,
    savePendingAction,
    readPendingAction,
    clearPendingAction,
    clearPendingActions,
    loginUrl: loginUrlFor,
  };
}

export const authCoordinator: AuthCoordinator = createAuthCoordinator();
