import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ServerApiError, serverApiFetch } from '@/lib/api/serverApiFetch';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the SSR loader boundary', () => {
  it('forwards the cookie and request id to the internal API without caching', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ success: true, contests: [1] }), { status: 200 });
    });

    const value = await serverApiFetch<{ success: boolean; contests: number[] }>('/api/contests', {
      cookie: 'session=abc',
      requestId: 'req-1',
      locale: 'en',
      baseUrl: 'http://internal:8889',
    });

    expect(value).toEqual({ success: true, contests: [1] });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://internal:8889/api/contests');
    expect(calls[0].init.cache).toBe('no-store');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Cookie).toBe('session=abc');
    expect(headers['X-Request-Id']).toBe('req-1');
  });

  it('validates the response against its schema', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: true, count: 'two' }), { status: 200 }));

    await expect(
      serverApiFetch('/api/demo', {
        baseUrl: 'http://internal:8889',
        schema: z.object({ success: z.literal(true), count: z.number() }),
      }),
    ).rejects.toBeInstanceOf(ServerApiError);
  });

  it('surfaces the server message and code on failure', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: false, error: 'Not allowed', code: 'forbidden' }), { status: 403 }));

    await expect(serverApiFetch('/api/demo', { baseUrl: 'http://internal:8889' })).rejects.toMatchObject({
      status: 403,
      message: 'Not allowed',
      code: 'forbidden',
    });
  });
});
