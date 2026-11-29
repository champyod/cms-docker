import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * The image optimizer is not an anonymous status oracle.
 *
 * F-503: `/_next/image?url=/api/users` answered 401 while the same request for
 * `/api/security/findings` answered 405 and a missing path answered 500 — the optimizer fetched any
 * same-origin path and reported that path's own status, so an unauthenticated caller could probe the
 * API surface through it. F-310 adds that the endpoint is reachable at all: `_next` is outside the
 * middleware matcher, so the session gate never saw it.
 *
 * The optimizer is now behind the session: an anonymous request gets one refusal whatever it names,
 * and a signed-in request still reaches Next's optimizer for a static asset.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ host: 'localhost:3000' }),
}));

const ORIGIN = 'http://localhost:3000';
const OPTIMIZER = '/_next/image';
const UNAUTHORIZED_BODY = '{"success":false,"error":"Unauthorized"}';

interface ProxyResult {
  readonly status: number;
  readonly body: string;
  readonly contentType: string | null;
}

async function runProxy(path: string, cookie?: string): Promise<ProxyResult> {
  vi.resetModules();
  vi.doMock('@/lib/auth', () => ({ slideSessionCookie: async () => undefined }));
  const { proxy } = await import('@/proxy');
  const { NextRequest } = await import('next/server');
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  const request = new NextRequest(new URL(path, ORIGIN), { headers });
  const response = await proxy(request);
  return {
    status: response.status,
    body: await response.text(),
    contentType: response.headers.get('content-type'),
  };
}

async function mintSessionCookie(): Promise<string> {
  vi.resetModules();
  vi.doUnmock('@/lib/auth');
  const { encrypt, SESSION_COOKIE_NAME } = await import('@/lib/session-token');
  const token = await encrypt({ userId: '2', username: 'ada', iat: Math.floor(Date.now() / 1000) });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function optimizerUrl(target: string): string {
  return `${OPTIMIZER}?url=${encodeURIComponent(target)}&w=64&q=75`;
}

describe('anonymous image optimizer', () => {
  beforeAll(() => {
    vi.stubEnv('AUTH_SECRET', 'panel-api-l10-suite-secret');
  });

  it.each([
    '/api/users',
    '/api/security/findings',
    '/api/backups/export',
    '/nope-xyz.png',
    '/favicon.ico',
  ])('answers one refusal for %s', async (target) => {
    const result = await runProxy(optimizerUrl(target));

    expect(result.status).toBe(401);
    expect(result.body).toBe(UNAUTHORIZED_BODY);
  });

  it('no longer distinguishes an API path from a static asset or a missing one', async () => {
    const api = await runProxy(optimizerUrl('/api/users'));
    const otherApi = await runProxy(optimizerUrl('/api/security/findings'));
    const missing = await runProxy(optimizerUrl('/nope-xyz.png'));
    const staticAsset = await runProxy(optimizerUrl('/favicon.ico'));

    for (const result of [otherApi, missing, staticAsset]) {
      expect(result.status).toBe(api.status);
      expect(result.body).toBe(api.body);
    }
  });

  it('still lets a signed-in request reach the optimizer for a static asset', async () => {
    const cookie = await mintSessionCookie();
    const result = await runProxy(optimizerUrl('/favicon.ico'), cookie);

    expect(result.status).not.toBe(401);
  });
});

describe('the optimizer is inside the middleware matcher', () => {
  it('names /_next/image so the gate is reached at all', async () => {
    const { config } = await import('@/proxy');

    expect(config.matcher).toContain('/_next/image');
  });
});

describe('the advisories F-310 named', () => {
  it('ships a Next whose patch level carries the fixes', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const pinned = pkg.dependencies.next.replace(/^[^0-9]*/, '');
    const [major, minor, patch] = pinned.split('.').map(Number);

    // GHSA-7qx7-33qx-rqx2 (SVG rejection bypass in this very endpoint), GHSA-f3mh-rxg3-f5g2,
    // GHSA-mc58-hwjq-p385 and four cache-disclosure advisories are all fixed in 16.4.5.
    const atLeastFixed = major * 10000 + minor * 100 + patch;
    expect(atLeastFixed).toBeGreaterThanOrEqual(16 * 10000 + 4 * 100 + 5);
    expect(pinned).toBe('16.4.6');
  });
});
