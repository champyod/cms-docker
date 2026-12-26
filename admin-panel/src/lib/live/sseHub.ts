import { authCoordinator, type AuthCoordinator } from '@/lib/auth/authCoordinator';
import { withBasePath } from '@/lib/base-path';
import { LIVE_IDLE_TIMEOUT_MS, LIVE_RECONNECT_MAX_MS, LIVE_RECONNECT_MIN_MS } from '@/lib/constants/live-stream';
import { decodeLiveEnvelope, type LiveSectionReads } from '@/lib/live/frames';
import { createSseParser, type ParsedSseEvent } from '@/lib/live/sseParser';

/**
 * The panel's one Server-Sent Events hub.
 *
 * Why one hub instead of one EventSource per component: HTTP/1.1 allows six connections per origin,
 * and every live surface used to open its own socket. One tab elects a leader per stream through a
 * Web Lock, the leader opens a `fetch` stream so the HTTP status is visible (401 refreshes once,
 * 403 stops, 502/503 backs off with `Last-Event-ID`), and the frames fan out to every tab through a
 * BroadcastChannel. Without those APIs the tab streams directly, which is still correct.
 */

export type SseStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'denied' | 'expired';
export type HubStatus = 'idle' | 'live' | 'reconnecting' | 'denied';

export interface SseError {
  readonly kind: 'malformed-frame';
}

export interface SseHandlers<T = unknown> {
  readonly onFrame?: (frame: T, readAt: string, reads?: LiveSectionReads) => void;
  readonly onStatus?: (status: SseStatus) => void;
  readonly onError?: (error: SseError) => void;
}

export interface SseSubscription {
  close(): void;
  getStatus(): SseStatus;
  refresh(): void;
}

export interface SseHub {
  subscribe<T = unknown>(url: string, handlers: SseHandlers<T>): SseSubscription;
  getStatus(): HubStatus;
  subscribeStatus(listener: (status: HubStatus) => void): () => void;
  lastEventId(url: string): string | null;
}

interface MinimalChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
}

type HubMessage =
  | { readonly kind: 'frame'; readonly url: string; readonly event: string; readonly data: string; readonly id: string | null }
  | { readonly kind: 'status'; readonly url: string; readonly status: SseStatus }
  | { readonly kind: 'status-request'; readonly url: string }
  | { readonly kind: 'refresh'; readonly url: string };

type Schedule = (fn: () => void, ms: number) => () => void;

export interface SseHubDeps {
  readonly fetch?: (input: string, init: RequestInit) => Promise<Response>;
  readonly auth?: Pick<AuthCoordinator, 'handleUnauthorized' | 'expireSession'>;
  readonly locks?: Pick<LockManager, 'request'> | null;
  readonly channelFactory?: (name: string) => MinimalChannel | null;
  readonly schedule?: Schedule;
  readonly random?: () => number;
  readonly reconnectMinMs?: number;
  readonly reconnectMaxMs?: number;
  readonly idleTimeoutMs?: number;
}

function defaultSchedule(fn: () => void, ms: number): () => void {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
}

function isHubMessage(value: unknown): value is HubMessage {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.url === 'string' && typeof record.kind === 'string';
}

export function createSseHub(deps: SseHubDeps = {}): SseHub {
  const fetchImpl = deps.fetch ?? ((input: string, init: RequestInit) => globalThis.fetch(input, init));
  const auth = (): Pick<AuthCoordinator, 'handleUnauthorized' | 'expireSession'> => deps.auth ?? authCoordinator;
  const schedule = deps.schedule ?? defaultSchedule;
  const random = deps.random ?? (() => Math.random());
  const minMs = deps.reconnectMinMs ?? LIVE_RECONNECT_MIN_MS;
  const maxMs = deps.reconnectMaxMs ?? LIVE_RECONNECT_MAX_MS;
  const idleMs = deps.idleTimeoutMs ?? LIVE_IDLE_TIMEOUT_MS;

  const lastEventIds = new Map<string, string>();
  const states = new Set<{ status: SseStatus }>();
  const statusListeners = new Set<(status: HubStatus) => void>();
  let hubStatus: HubStatus = 'idle';

  function aggregate(): HubStatus {
    const all = [...states];
    if (all.length === 0) return 'idle';
    if (all.some((state) => state.status === 'denied' || state.status === 'expired')) return 'denied';
    if (all.some((state) => state.status === 'reconnecting')) return 'reconnecting';
    if (all.some((state) => state.status === 'live')) return 'live';
    return 'idle';
  }

  function notifyHub(): void {
    const next = aggregate();
    if (next === hubStatus) return;
    hubStatus = next;
    for (const listener of statusListeners) listener(next);
  }

  function backoff(attempt: number): number {
    const base = Math.min(maxMs, minMs * 2 ** Math.max(0, attempt - 1));
    return Math.round(base * (0.8 + random() * 0.4));
  }

  function locksDeps(): Pick<LockManager, 'request'> | null {
    const locks = deps.locks !== undefined ? deps.locks : typeof navigator !== 'undefined' ? navigator.locks : null;
    return locks ?? null;
  }

  function openChannel(name: string): MinimalChannel | null {
    if (deps.channelFactory) return deps.channelFactory(name);
    return typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(name) : null;
  }

  function subscribe<T = unknown>(url: string, handlers: SseHandlers<T>): SseSubscription {
    const state = { status: 'idle' as SseStatus };
    const key = url;
    let closed = false;
    let terminal = false;
    let isLeader = false;
    let pendingRefresh = false;
    let controller: AbortController | null = null;
    let idleCancel: (() => void) | null = null;
    let waitCancel: (() => void) | null = null;
    let wake: (() => void) | null = null;

    const locks = locksDeps();
    const channelName = `cms_sse:${key}`;
    const channel = locks === null ? null : openChannel(channelName);
    const useShared = channel !== null && locks !== null;

    function setStatus(status: SseStatus): void {
      if (state.status === status) return;
      state.status = status;
      handlers.onStatus?.(status);
      if (isLeader && channel) publish({ kind: 'status', url: key, status });
      notifyHub();
    }

    function publish(message: HubMessage): void {
      try {
        channel?.postMessage(message);
      } catch {
        // A closed peer channel must not break the stream that produced the frame.
      }
    }

    function applyFrame(event: { event: string; data: string; id: string | null }): void {
      let envelope: { frame: T; readAt: string; reads?: LiveSectionReads } | null = null;
      try {
        envelope = decodeLiveEnvelope<T>(event.data);
      } catch {
        envelope = null;
      }
      if (!envelope) {
        handlers.onError?.({ kind: 'malformed-frame' });
        return;
      }
      handlers.onFrame?.(envelope.frame, envelope.readAt, envelope.reads);
    }

    function onChannelMessage(event: MessageEvent): void {
      const message = event.data;
      if (!isHubMessage(message) || message.url !== key) return;
      if (message.kind === 'frame') applyFrame({ event: message.event, data: message.data, id: message.id });
      else if (message.kind === 'status') setStatus(message.status);
      else if (message.kind === 'status-request' && isLeader) publish({ kind: 'status', url: key, status: state.status });
      else if (message.kind === 'refresh' && isLeader) requestReconnect();
    }
    channel?.addEventListener('message', onChannelMessage);

    function resetIdle(nextController: AbortController): void {
      idleCancel?.();
      if (closed || terminal) return;
      idleCancel = schedule(() => nextController.abort(), idleMs);
    }

    function deliver(event: ParsedSseEvent): boolean {
      if (event.id !== null) lastEventIds.set(key, event.id);
      if (event.event === 'session_expired') {
        terminal = true;
        auth().expireSession();
        setStatus('expired');
        controller?.abort();
        return true;
      }
      if (isLeader && channel) publish({ kind: 'frame', url: key, event: event.event, data: event.data, id: event.id });
      applyFrame(event);
      return false;
    }

    async function readStream(body: ReadableStream<Uint8Array>, streamController: AbortController): Promise<boolean> {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      const parser = createSseParser();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          if (closed) return false;
          for (const event of parser.push(decoder.decode(chunk.value, { stream: true }))) {
            if (deliver(event)) return true;
            resetIdle(streamController);
          }
        }
        if (!closed) {
          for (const event of parser.flush()) {
            if (deliver(event)) return true;
          }
        }
      } catch {
        if (closed || terminal) return terminal;
      } finally {
        reader.releaseLock();
      }
      return terminal;
    }

    function sleep(ms: number): Promise<void> {
      return new Promise((resolve) => {
        const done = (): void => {
          wake = null;
          waitCancel = null;
          resolve();
        };
        wake = done;
        waitCancel = schedule(done, ms);
      });
    }

    function requestReconnect(): void {
      if (closed || terminal) return;
      pendingRefresh = true;
      waitCancel?.();
      waitCancel = null;
      wake?.();
      controller?.abort();
    }

    async function connect(): Promise<void> {
      let attempt = 0;
      let authRetried = false;
      const base = withBasePath(key);
      while (!closed && !terminal) {
        if (pendingRefresh) {
          pendingRefresh = false;
          attempt = 0;
          authRetried = false;
        }
        const streamController = new AbortController();
        controller = streamController;
        setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
        const headers: Record<string, string> = { Accept: 'text/event-stream' };
        const lastId = lastEventIds.get(key);
        if (lastId) headers['Last-Event-ID'] = lastId;
        resetIdle(streamController);
        let retryAfter: number | null = null;
        let stopped = false;
        try {
          const response = await fetchImpl(base, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
            signal: streamController.signal,
          });
          if (closed) return;
          if (response.status === 401) {
            const outcome = await auth().handleUnauthorized();
            if (outcome.refreshed && !authRetried) {
              authRetried = true;
              attempt = 0;
              stopped = true;
            } else {
              setStatus('denied');
              return;
            }
          } else if (response.status === 403) {
            setStatus('denied');
            return;
          } else if (!response.ok || !response.body) {
            attempt += 1;
            retryAfter = backoff(attempt);
          } else {
            setStatus('live');
            attempt = 0;
            const result = await readStream(response.body, streamController);
            if (closed || result) return;
            attempt += 1;
            retryAfter = backoff(attempt);
          }
        } catch {
          if (closed) return;
          if (!terminal) {
            attempt += 1;
            retryAfter = backoff(attempt);
          }
        } finally {
          idleCancel?.();
          idleCancel = null;
          streamController.abort();
          controller = null;
        }
        if (closed || terminal) return;
        if (pendingRefresh) {
          pendingRefresh = false;
          attempt = 0;
          authRetried = false;
          continue;
        }
        if (stopped) continue;
        await sleep(retryAfter ?? backoff(attempt));
      }
    }

    states.add(state);
    if (useShared && locks && channel) {
      const lockName = `cms_sse_leader:${key}`;
      publish({ kind: 'status-request', url: key });
      void locks.request(lockName, async () => {
        if (closed) return;
        isLeader = true;
        publish({ kind: 'status', url: key, status: 'connecting' });
        await connect();
      });
    } else {
      isLeader = true;
      void connect();
    }

    return {
      close(): void {
        if (closed) return;
        closed = true;
        terminal = true;
        idleCancel?.();
        idleCancel = null;
        waitCancel?.();
        waitCancel = null;
        wake?.();
        controller?.abort();
        channel?.removeEventListener('message', onChannelMessage);
        channel?.close();
        states.delete(state);
        notifyHub();
      },
      getStatus: () => state.status,
      refresh(): void {
        if (closed || terminal) return;
        if (useShared && channel && !isLeader) {
          publish({ kind: 'refresh', url: key });
          return;
        }
        requestReconnect();
      },
    };
  }

  return {
    subscribe,
    getStatus: () => hubStatus,
    subscribeStatus(listener): () => void {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    lastEventId: (url) => lastEventIds.get(url) ?? null,
  };
}

export const sseHub = createSseHub();
