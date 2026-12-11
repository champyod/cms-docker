import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'proxy-asset-methods-suite-secret';
const CHUNK = '/_next/static/chunks/00wug057c850a.js';

beforeAll(() => {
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

async function buildRequest(pathname: string, method: string): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const headers = new Headers();
  if (method !== 'GET' && method !== 'HEAD') headers.set('origin', ORIGIN);
  return new RequestCtor(new URL(pathname, ORIGIN), { method, headers });
}

async function loadProxy(): Promise<typeof import('@/proxy')> {
  vi.resetModules();
  vi.doMock('@/lib/auth', () => ({ slideSessionCookie: async (): Promise<void> => undefined }));
  vi.doMock('@/lib/session-token', () => ({
    SESSION_COOKIE_NAME: 'session',
    readSessionClaims: async (): Promise<unknown> => null,
  }));
  return await import('@/proxy');
}

describe('a build chunk asked for with an unsupported method', () => {
  it('answers 405 with the allowed methods instead of a server error', async () => {
    const proxy = await loadProxy();
    for (const method of ['OPTIONS', 'PUT', 'DELETE', 'POST', 'PATCH']) {
      const response = await proxy.proxy(await buildRequest(CHUNK, method));
      expect(response.status, `${method} on a chunk`).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
    }
  });

  it('answers 405 on the asset root as well', async () => {
    const proxy = await loadProxy();
    const response = await proxy.proxy(await buildRequest('/_next/static', 'OPTIONS'));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD');
  });
});

describe('a build chunk asked for with a read method', () => {
  it('is forwarded', async () => {
    const proxy = await loadProxy();
    for (const method of ['GET', 'HEAD']) {
      const response = await proxy.proxy(await buildRequest(CHUNK, method));
      expect(response.status, `${method} on a chunk`).toBeLessThan(400);
    }
  });
});

describe('a path that only looks like the asset root', () => {
  it('is not gated', async () => {
    const proxy = await loadProxy();
    const response = await proxy.proxy(await buildRequest('/_next/staticky.css', 'OPTIONS'));
    expect(response.status).toBeLessThan(400);
  });
});
