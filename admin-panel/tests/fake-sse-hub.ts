import type { SseHandlers, SseStatus, SseSubscription } from '@/lib/live/sseHub';
import { FRAME_READ_AT } from './stream-frames';

export interface FakeSseSubscription {
  readonly url: string;
  readonly handlers: SseHandlers<unknown>;
  status: SseStatus;
  closed: boolean;
  close(): void;
  refresh(): void;
  getStatus(): SseStatus;
}

function isReadableReads(reads: unknown): boolean {
  if (reads === undefined) return true;
  if (typeof reads !== 'object' || reads === null || Array.isArray(reads)) return false;
  return Object.values(reads).every(
    (instant) => typeof instant === 'string' && !Number.isNaN(Date.parse(instant)),
  );
}

export const fakeSseHub = {
  subscriptions: [] as FakeSseSubscription[],
  subscribe(url: string, handlers: SseHandlers<unknown>): SseSubscription {
    const entry: FakeSseSubscription = {
      url,
      handlers,
      status: 'connecting',
      closed: false,
      close() {
        entry.closed = true;
      },
      refresh() {
        // The tests drive refresh state by emitting status transitions themselves.
      },
      getStatus() {
        return entry.status;
      },
    };
    fakeSseHub.subscriptions.push(entry);
    handlers.onStatus?.('connecting');
    return {
      close: entry.close,
      refresh: entry.refresh,
      getStatus: entry.getStatus,
    };
  },
  latest(): FakeSseSubscription | undefined {
    return fakeSseHub.subscriptions.at(-1);
  },
  emitFrame(frame: unknown, readAt: string = FRAME_READ_AT, reads?: unknown): void {
    const entry = fakeSseHub.latest();
    if (entry === undefined) return;
    if (typeof readAt !== 'string' || Number.isNaN(Date.parse(readAt)) || !isReadableReads(reads)) {
      entry.handlers.onError?.({ kind: 'malformed-frame' });
      return;
    }
    entry.handlers.onFrame?.(frame, readAt, reads as never);
  },
  emitStatus(status: SseStatus): void {
    const entry = fakeSseHub.latest();
    if (entry !== undefined) {
      entry.status = status;
      entry.handlers.onStatus?.(status);
    }
  },
  reset(): void {
    fakeSseHub.subscriptions.length = 0;
  },
};
