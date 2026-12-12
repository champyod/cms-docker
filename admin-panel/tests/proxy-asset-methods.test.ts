import { describe, expect, it } from 'vitest';
import { buildRequest, holdProxyEnvironment, loadProxy, PROXY_ORIGIN } from './proxy-test-kit';

const CHUNK = '/_next/static/chunks/00wug057c850a.js';
const WRITES = ['OPTIONS', 'PUT', 'DELETE', 'POST', 'PATCH'];

holdProxyEnvironment();

describe('a build chunk asked for with an unsupported method', () => {
  it('answers 405 with the allowed methods instead of a server error', async () => {
    const proxy = await loadProxy(null);
    for (const method of WRITES) {
      const response = await proxy.proxy(await buildRequest(CHUNK, method, PROXY_ORIGIN));
      expect(response.status, `${method} on a chunk`).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
    }
  });

  it('answers 405 on the asset root as well', async () => {
    const proxy = await loadProxy(null);
    const response = await proxy.proxy(await buildRequest('/_next/static', 'OPTIONS', PROXY_ORIGIN));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD');
  });
});

describe('a build chunk asked for with a read method', () => {
  it('is forwarded', async () => {
    const proxy = await loadProxy(null);
    for (const method of ['GET', 'HEAD']) {
      const response = await proxy.proxy(await buildRequest(CHUNK, method, PROXY_ORIGIN));
      expect(response.status, `${method} on a chunk`).toBeLessThan(400);
    }
  });
});

describe('a path that only looks like the asset root', () => {
  it('is not gated', async () => {
    const proxy = await loadProxy(null);
    const response = await proxy.proxy(await buildRequest('/_next/staticky.css', 'OPTIONS', PROXY_ORIGIN));
    expect(response.status).toBeLessThan(400);
  });
});
