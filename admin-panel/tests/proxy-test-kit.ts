import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import type { NextRequest } from 'next/server';

/** What the two middleware suites share: the origin, the pinned secret, and the proxy loader. */
export const PROXY_ORIGIN = 'http://localhost:3000';

const SHELL_SECRET = 'proxy-suite-secret';

/** Pins the secret the auth module reads, then restores the environment after the file finishes. */
export function holdProxyEnvironment(): void {
  beforeAll(() => {
    vi.stubEnv('AUTH_SECRET', SHELL_SECRET);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.doUnmock('@/lib/auth');
    vi.doUnmock('@/lib/session-token');
    vi.resetModules();
  });
}

/** The proxy with a session whose claims the caller chooses: null means no live session. */
export async function loadProxy(
  claims: Record<string, unknown> | null
): Promise<typeof import('@/proxy')> {
  vi.resetModules();
  vi.doMock('@/lib/auth', () => ({ slideSessionCookie: async (): Promise<void> => undefined }));
  vi.doMock('@/lib/session-token', () => ({
    SESSION_COOKIE_NAME: 'session',
    readSessionClaims: async (): Promise<unknown> => claims,
  }));
  return await import('@/proxy');
}

/** A request as the browser sends it: an origin on anything that writes, as the panel requires. */
export async function buildRequest(
  pathname: string,
  method: string,
  origin?: string
): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const headers = new Headers();
  if (origin !== undefined) headers.set('origin', origin);
  return new RequestCtor(new URL(pathname, PROXY_ORIGIN), { method, headers });
}
