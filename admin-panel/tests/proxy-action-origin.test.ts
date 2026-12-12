import { describe, expect, it } from 'vitest';
import type { NextRequest } from 'next/server';
import { buildRequest, holdProxyEnvironment, loadProxy, PROXY_ORIGIN } from './proxy-test-kit';

holdProxyEnvironment();

const LIVE_SESSION = { userId: 1, username: 'operator' };

interface ActionHeaders {
  origin?: string;
  session?: 'live' | 'anonymous';
}

function claimsFor(headers: ActionHeaders): Record<string, unknown> | null {
  return headers.session === 'live' ? LIVE_SESSION : null;
}

/** A server-action POST as Next hands it to the proxy: the action header is what marks it as one. */
async function buildActionRequest(headers: ActionHeaders): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const requestHeaders = new Headers({ 'next-action': 'action-id' });
  if (headers.origin !== undefined) requestHeaders.set('origin', headers.origin);
  return new RequestCtor(new URL('/en/auth/login', PROXY_ORIGIN), {
    method: 'POST',
    headers: requestHeaders,
  });
}

describe('a server action posted from a foreign origin', () => {
  it('is refused with 403 rather than left to fail as a server error', async () => {
    const headers: ActionHeaders = { origin: 'https://evil.example', session: 'anonymous' };
    const proxy = await loadProxy(claimsFor(headers));
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });

  it('is refused with 403 even when the caller holds a live session', async () => {
    const headers: ActionHeaders = { origin: 'https://evil.example', session: 'live' };
    const proxy = await loadProxy(claimsFor(headers));
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });

  it('is refused with 403 when the request carries no origin at all', async () => {
    const headers: ActionHeaders = { session: 'live' };
    const proxy = await loadProxy(claimsFor(headers));
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBe(403);
  });
});

describe('a server action posted from this panel', () => {
  it('is forwarded, not refused', async () => {
    const headers: ActionHeaders = { origin: PROXY_ORIGIN, session: 'live' };
    const proxy = await loadProxy(claimsFor(headers));
    const response = await proxy.proxy(await buildActionRequest(headers));
    expect(response.status).toBeLessThan(400);
  });
});
