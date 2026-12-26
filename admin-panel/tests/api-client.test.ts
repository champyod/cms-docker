import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ApiClient } from '@/lib/api/apiClient';

const payloadSchema = z.object({ success: z.literal(true), value: z.number() });

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('the typed API client', () => {
  it('sends the credentials and returns the schema-validated value', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const client = new ApiClient({
      fetch: async (url, init) => {
        calls.push({ url, init });
        return jsonResponse({ success: true, value: 7 });
      },
      auth: { handleUnauthorized: async () => ({ refreshed: false }), expireSession: () => undefined },
    });

    const outcome = await client.request('/api/demo', { schema: payloadSchema });

    expect(outcome).toEqual({ ok: true, value: { success: true, value: 7 }, status: 200 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/demo');
    expect(calls[0].init.credentials).toBe('same-origin');
  });

  it('refuses a response that does not match its contract', async () => {
    const client = new ApiClient({
      fetch: async () => jsonResponse({ success: true, value: 'seven' }),
      auth: { handleUnauthorized: async () => ({ refreshed: false }), expireSession: () => undefined },
    });

    const outcome = await client.request('/api/demo', { schema: payloadSchema });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toContain('did not match its contract');
  });

  it('refreshes once on 401 and retries the request', async () => {
    let requests = 0;
    let refreshes = 0;
    const client = new ApiClient({
      fetch: async () => {
        requests += 1;
        return requests === 1 ? jsonResponse({ success: false, error: 'expired' }, 401) : jsonResponse({ success: true, value: 9 });
      },
      auth: {
        handleUnauthorized: async () => {
          refreshes += 1;
          return { refreshed: true };
        },
        expireSession: () => undefined,
      },
    });

    const outcome = await client.request('/api/demo', { schema: payloadSchema });

    expect(outcome).toEqual({ ok: true, value: { success: true, value: 9 }, status: 200 });
    expect(refreshes).toBe(1);
    expect(requests).toBe(2);
  });

  it('expires the session when the retried request is still unauthorised', async () => {
    let expirations = 0;
    const client = new ApiClient({
      fetch: async (_url, init) => {
        if (init.method === 'POST') return jsonResponse({}, 200);
        return jsonResponse({ success: false, error: 'expired' }, 401);
      },
      auth: {
        handleUnauthorized: async () => ({ refreshed: true }),
        expireSession: () => {
          expirations += 1;
        },
      },
    });

    const outcome = await client.request('/api/demo', { schema: payloadSchema });

    expect(outcome.ok).toBe(false);
    expect(expirations).toBe(1);
  });

  it('keeps the legacy envelope shape for existing callers', async () => {
    const client = new ApiClient({
      fetch: async () => jsonResponse({ success: true, contests: [1, 2] }),
      auth: { handleUnauthorized: async () => ({ refreshed: false }), expireSession: () => undefined },
    });

    const result = await client.get<unknown>('/api/contests');

    expect(result.success).toBe(true);
    expect(result.contests).toEqual([1, 2]);
  });
});
