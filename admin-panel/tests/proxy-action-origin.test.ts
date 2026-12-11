import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'proxy-action-origin-suite-secret';

beforeAll(() => {
  // Pinned so the auth module takes the configured-secret branch instead of minting a random one.
  vi.stubEnv('AUTH_SECRET', SECRET);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.doUnmock('@/lib/auth');
  vi.doUnmock('@/lib/session-token');
  vi.resetModules();
});

interface ActionHeaders {
  origin?: string;
  session?: 'live' | 'anonymous';
}

/** A server-action POST as Next hands it to the proxy: the action header is what marks it as one. */
async function buildActionRequest(headers: ActionHeaders): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const requestHeaders = new Headers({ 'next-action': 'action-id' });
  if (headers.origin !== undefined) requestHeaders.set('origin', headers.origin);
  return new RequestCtor(new URL('/en/auth/login', ORIGIN), { method: 'POST', headers: requestHeaders });
}

async function loadProxy(headers: ActionHeaders): Promise<typeof import('@/proxy')> {
  const claims = headers.session === 'live' ? { userId: 1, username: 'operator' } : null;
  vi.resetModules();
  vi.doMock('@/lib/auth', () => ({ slideSessionCookie: async (): Promise<void> => undefined }));
  vi.doMock('@/lib/session-token', () => ({
    SESSION_COOKIE_NAME: 'session',
    readSessionClaims: async (): Promise<unknown> => claims,
  }));
  return await import('@/proxy');
}

describe('a server action posted from a foreign origin', () => {
  it('is refused with 403 rather than left to fail as a server error', async () => {
    const headers: ActionHeaders = { origin: 'https://evil.example', session: 'anonymous' };
    const proxy = await loadProxy(headers);
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });

  it('is refused with 403 even when the caller holds a live session', async () => {
    const headers: ActionHeaders = { origin: 'https://evil.example', session: 'live' };
    const proxy = await loadProxy(headers);
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });

  it('is refused with 403 when the request carries no origin at all', async () => {
    const headers: ActionHeaders = { session: 'live' };
    const proxy = await loadProxy(headers);
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });
});

describe('a server action posted from this panel', () => {
  it('is forwarded, not refused', async () => {
    const headers: ActionHeaders = { origin: ORIGIN, session: 'live' };
    const proxy = await loadProxy(headers);
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBeLessThan(400);
  });
});
