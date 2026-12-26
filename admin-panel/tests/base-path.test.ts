import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

import { DEFAULT_LOCALE } from '@/lib/locales';
import { buildRoute } from '@/lib/navigation/routes';

const ORIGIN = 'http://localhost:3000';
const BETA_BASE_PATH = '/beta';
const ROOT_BASE_PATH = '';

beforeAll(() => {
  // Pinned so the minting helper and the proxy verify with the same secret; a random fallback
  // generated in one module instance would not verify in another.
  vi.stubEnv('AUTH_SECRET', 'base-path-suite-secret');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.stubEnv('AUTH_SECRET', 'base-path-suite-secret');
});

async function loadBasePath(basePath: string): Promise<typeof import('@/lib/base-path')> {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', basePath);
  vi.resetModules();
  return await import('@/lib/base-path');
}

interface RequestOptions {
  readonly cookie?: string;
  readonly method?: string;
  readonly headers?: Record<string, string>;
}

/** A request as Next hands middleware: the URL still carries the prefix and reports it separately
 * on `nextUrl.basePath`, which is what leaves `nextUrl.pathname` with the prefix stripped. */
async function buildRequest(
  pathname: string,
  basePath: string,
  options: RequestOptions = {},
): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const url = new URL(pathname, ORIGIN);
  const headers: Record<string, string> = { ...options.headers };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  const init = {
    ...(basePath === ROOT_BASE_PATH ? {} : { nextConfig: { basePath } }),
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
  };
  return new RequestCtor(url, init);
}

async function loadProxy(basePath: string): Promise<typeof import('@/proxy')> {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', basePath);
  vi.resetModules();
  return await import('@/proxy');
}

async function loadSignoutRoute(basePath: string): Promise<typeof import('@/app/[locale]/auth/signout/route')> {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', basePath);
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })));
  return await import('@/app/[locale]/auth/signout/route');
}

function pathnameOf(location: string): string {
  return new URL(location, ORIGIN).pathname;
}

function locationPathname(response: Response): string {
  const location = response.headers.get('location');
  if (location === null) throw new Error('response carried no Location header');
  return pathnameOf(location);
}

/** Runs the signout POST and reads the Location it emits. */
async function signoutLocation(locale: string, basePath: string): Promise<string> {
  const route = await loadSignoutRoute(basePath);
  const request = await buildRequest(`/${locale}/auth/signout`, basePath, {
    method: 'POST',
    headers: { origin: ORIGIN, host: 'localhost:3000' },
  });
  const response = await route.POST(request, { params: Promise.resolve({ locale }) });
  return locationPathname(response);
}

describe('withBasePath', () => {
  it('returns a root-absolute path untouched when the deployment has no base path', async () => {
    const { withBasePath } = await loadBasePath(ROOT_BASE_PATH);

    expect(withBasePath('/api/users')).toBe('/api/users');
  });

  it('prefixes a root-absolute path when the deployment sets one', async () => {
    const { withBasePath } = await loadBasePath(BETA_BASE_PATH);

    expect(withBasePath('/api/users')).toBe('/beta/api/users');
  });

  it('prefixes a path that carries a query string', async () => {
    const { withBasePath } = await loadBasePath(BETA_BASE_PATH);

    expect(withBasePath('/api/users?page=2&search=ada')).toBe('/beta/api/users?page=2&search=ada');
  });

  it('leaves a URL that already names its own origin alone', async () => {
    const { withBasePath } = await loadBasePath(BETA_BASE_PATH);

    expect(withBasePath('https://example.test/api/users')).toBe('https://example.test/api/users');
    expect(withBasePath('blob:http://localhost:3000/9c1e')).toBe('blob:http://localhost:3000/9c1e');
  });
});

describe('proxy locale redirect', () => {
  it('keeps the root behaviour when no base path is configured', async () => {
    const { proxy } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(await buildRequest('/dashboard', ROOT_BASE_PATH));

    expect(response.status).toBe(307);
    expect(locationPathname(response)).toBe('/en/dashboard');
  });

  it('emits the prefix the browser sent when a base path is configured', async () => {
    const { proxy } = await loadProxy(BETA_BASE_PATH);

    const response = await proxy(await buildRequest('/beta/dashboard', BETA_BASE_PATH));

    expect(response.status).toBe(307);
    expect(locationPathname(response)).toBe('/beta/en/dashboard');
  });

  it('emits the prefix for the bare base path itself', async () => {
    const { proxy } = await loadProxy(BETA_BASE_PATH);

    const response = await proxy(await buildRequest('/beta', BETA_BASE_PATH));

    expect(locationPathname(response)).toBe('/beta/en');
  });

  it('recognises the locale it redirects to, so the prefix is not applied twice', async () => {
    const { proxy } = await loadProxy(BETA_BASE_PATH);

    // A session, because this asserts the locale logic does not re-prefix — not that an
    // unauthenticated request is served; the proxy gate now sends that to the login.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));
    const response = await proxy(await buildRequest('/beta/en/dashboard', BETA_BASE_PATH, { cookie: 'session=live' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('carries the query string across the redirect', async () => {
    const { proxy } = await loadProxy(BETA_BASE_PATH);

    const response = await proxy(await buildRequest('/beta/search?q=ada', BETA_BASE_PATH));

    expect(locationPathname(response)).toBe('/beta/en/search');
    expect(response.headers.get('location')).toContain('?q=ada');
  });
});

describe('signout route Location', () => {
  it('keeps the root behaviour when no base path is configured', async () => {
    expect(await signoutLocation('en', ROOT_BASE_PATH)).toBe('/en/auth/login');
  });

  it('prefixes the login path, because a Route Handler emits Location verbatim', async () => {
    expect(await signoutLocation('en', BETA_BASE_PATH)).toBe('/beta/en/auth/login');
  });

  it('prefixes the fallback locale path too', async () => {
    expect(await signoutLocation('xx', BETA_BASE_PATH)).toBe(`/beta/${DEFAULT_LOCALE}/auth/login`);
  });
});

describe('page redirects', () => {
  /** Why pinned rather than assumed: Next turns a redirect thrown while rendering a page into its
   * Location header and calls this exact helper first (setHTTPAccessFallbackOrRedirectStatus in
   * app-render). The panel must therefore leave a page-level target unprefixed, or the prefix lands
   * twice; this fails if the framework ever stops prefixing, which is when the panel has to start. */
  it('leaves the prefix to the framework, which adds it to a rendered redirect target', async () => {
    const { addPathPrefix } = await import('next/dist/shared/lib/router/utils/add-path-prefix');
    const target = buildRoute(DEFAULT_LOCALE, 'contests.list');

    expect(target.startsWith(BETA_BASE_PATH)).toBe(false);
    expect(addPathPrefix(target, BETA_BASE_PATH)).toBe(`${BETA_BASE_PATH}${target}`);
  });
});
