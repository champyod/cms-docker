import { describe, expect, it } from 'vitest';

import { createAuthCoordinator } from '@/lib/auth/authCoordinator';
import { createSseParser } from '@/lib/live/sseParser';
import { createSseHub, type SseHubDeps, type SseStatus } from '@/lib/live/sseHub';

const READ_AT = '2026-12-25T00:00:00.000Z';

function streamResponse(text: string, status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(text));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

const scheduleShort = ((fn: () => void, ms: number): (() => void) => {
  if (ms <= 100) queueMicrotask(fn);
  return () => undefined;
}) satisfies SseHubDeps['schedule'];

async function settle(predicate: () => boolean, tries = 200): Promise<void> {
  for (let index = 0; index < tries && !predicate(); index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function hubWith(
  responses: Response[],
  calls: Array<{ headers: Record<string, string> }>,
  auth: SseHubDeps['auth'],
): ReturnType<typeof createSseHub> {
  return createSseHub({
    fetch: async (_url, init) => {
      calls.push({ headers: (init.headers ?? {}) as Record<string, string> });
      return responses.shift() ?? new Response('no more responses', { status: 403 });
    },
    auth,
    locks: null,
    channelFactory: () => null,
    schedule: scheduleShort,
    random: () => 0.5,
    reconnectMinMs: 1,
    reconnectMaxMs: 4,
    idleTimeoutMs: 60_000,
  });
}

const noRefresh: SseHubDeps['auth'] = {
  handleUnauthorized: async () => ({ refreshed: false }),
  expireSession: () => undefined,
};

describe('the SSE wire parser', () => {
  it('reads event, data, id and comments, and joins multi-line data', () => {
    const parser = createSseParser();
    expect(parser.push(': keep-alive\n\nevent: message\nid: 7\ndata: a\n')).toEqual([]);
    const events = parser.push('data: b\n\n');
    expect(events).toEqual([{ event: 'message', data: 'a\nb', id: '7' }]);
    expect(parser.flush()).toEqual([]);
  });
});

describe('the SSE hub', () => {
  it('retries 502 with the Last-Event-ID it received and stops on 403', async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    const responses = [
      new Response('bad gateway', { status: 502 }),
      streamResponse(`id: 7\ndata: {"readAt":"${READ_AT}","frame":{"n":1}}\n\n`),
      new Response('forbidden', { status: 403 }),
    ];
    const hub = hubWith(responses, calls, noRefresh);
    const frames: unknown[] = [];
    const statuses: SseStatus[] = [];

    const subscription = hub.subscribe('/api/users/stream', {
      onFrame: (frame) => frames.push(frame),
      onStatus: (status) => statuses.push(status),
    });

    await settle(() => subscription.getStatus() === 'denied');
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(frames).toEqual([{ n: 1 }]);
    expect(calls).toHaveLength(3);
    expect(calls[0].headers['Last-Event-ID']).toBeUndefined();
    expect(calls[1].headers['Last-Event-ID']).toBeUndefined();
    expect(calls[2].headers['Last-Event-ID']).toBe('7');
    expect(subscription.getStatus()).toBe('denied');
    expect(statuses).toContain('reconnecting');
    expect(statuses[statuses.length - 1]).toBe('denied');
    expect(hub.getStatus()).toBe('denied');

    subscription.close();
    expect(hub.getStatus()).toBe('idle');
  });

  it('refreshes once on 401 and reopens the stream', async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    let refreshes = 0;
    const responses = [
      new Response('unauthorised', { status: 401 }),
      streamResponse(`data: {"readAt":"${READ_AT}","frame":{"n":2}}\n\n`),
      new Response('forbidden', { status: 403 }),
    ];
    const hub = hubWith(responses, calls, {
      handleUnauthorized: async () => {
        refreshes += 1;
        return { refreshed: true };
      },
      expireSession: () => undefined,
    });
    const frames: unknown[] = [];
    const subscription = hub.subscribe('/api/users/stream', { onFrame: (frame) => frames.push(frame) });

    await settle(() => subscription.getStatus() === 'denied');

    expect(refreshes).toBe(1);
    expect(frames).toEqual([{ n: 2 }]);
    expect(calls.length).toBe(3);
    subscription.close();
  });

  it('stops immediately on 403 without refreshing', async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    let refreshes = 0;
    const hub = hubWith([new Response('forbidden', { status: 403 })], calls, {
      handleUnauthorized: async () => {
        refreshes += 1;
        return { refreshed: true };
      },
      expireSession: () => undefined,
    });
    const subscription = hub.subscribe('/api/users/stream', { onFrame: () => undefined });

    await settle(() => subscription.getStatus() === 'denied');
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(refreshes).toBe(0);
    expect(calls).toHaveLength(1);
    expect(subscription.getStatus()).toBe('denied');
    subscription.close();
  });

  it('expires the session immediately on an event: session_expired frame', async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    let expirations = 0;
    const hub = hubWith([streamResponse('event: session_expired\ndata: {"code":"session_expired"}\n\n')], calls, {
      handleUnauthorized: async () => ({ refreshed: false }),
      expireSession: () => {
        expirations += 1;
      },
    });
    const statuses: SseStatus[] = [];
    const subscription = hub.subscribe('/api/users/stream', { onStatus: (status) => statuses.push(status) });

    await settle(() => expirations === 1);

    expect(expirations).toBe(1);
    expect(statuses).toContain('expired');
    subscription.close();
  });

  it('turns an event: session_expired frame into one login redirect with no click', async () => {
    const navigations: string[] = [];
    const coordinator = createAuthCoordinator({
      fetch: async () => new Response('{}', { status: 401 }),
      storage: null,
      sharedStorage: null,
      locks: null,
      navigate: (url) => navigations.push(url),
      eventTarget: { dispatchEvent: () => true },
      pathname: () => '/en/users',
      channelFactory: () => null,
    });
    const calls: Array<{ headers: Record<string, string> }> = [];
    const hub = createSseHub({
      fetch: async (_url, init) => {
        calls.push({ headers: (init.headers ?? {}) as Record<string, string> });
        return streamResponse('event: session_expired\ndata: {"code":"session_expired"}\n\n');
      },
      auth: coordinator,
      locks: null,
      channelFactory: () => null,
      schedule: scheduleShort,
      idleTimeoutMs: 60_000,
    });
    const subscription = hub.subscribe('/api/users/stream', { onFrame: () => undefined });

    await settle(() => navigations.length === 1);

    expect(navigations).toEqual(['/en/auth/login?next=%2Fen%2Fusers']);
    expect(calls).toHaveLength(1);
    subscription.close();
  });

  it('reopens immediately on refresh without waiting for the reconnect delay', async () => {
    let opened = 0;
    const calls: Array<{ headers: Record<string, string> }> = [];
    const hub = createSseHub({
      fetch: async (_url, init) => {
        calls.push({ headers: (init.headers ?? {}) as Record<string, string> });
        opened += 1;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            if (opened > 1) {
              controller.enqueue(new TextEncoder().encode(`data: {"readAt":"${READ_AT}","frame":{"n":2}}\n\n`));
            }
            init.signal?.addEventListener('abort', () => {
              controller.error(new DOMException('Aborted', 'AbortError'));
            });
          },
        });
        return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      },
      auth: noRefresh,
      locks: null,
      channelFactory: () => null,
      schedule: scheduleShort,
      random: () => 0.5,
      reconnectMinMs: 1,
      reconnectMaxMs: 4,
      idleTimeoutMs: 60_000,
    });
    const statuses: SseStatus[] = [];
    const frames: unknown[] = [];
    const subscription = hub.subscribe('/api/users/stream', {
      onFrame: (frame) => frames.push(frame),
      onStatus: (status) => statuses.push(status),
    });

    await settle(() => calls.length === 1);
    subscription.refresh();
    await settle(() => frames.length === 1);

    expect(calls.length).toBe(2);
    expect(frames).toEqual([{ n: 2 }]);
    expect(statuses[statuses.length - 1]).toBe('live');
    subscription.close();
  });
});
