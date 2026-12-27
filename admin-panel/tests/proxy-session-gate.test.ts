import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const ORIGIN = 'http://localhost:3000';
const BETA_BASE_PATH = '/beta';
const ROOT_BASE_PATH = '';

interface LoadedProxy {
  readonly proxy: typeof import('@/proxy')['proxy'];
  readonly fetchMock: ReturnType<typeof vi.fn>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function buildRequest(
  pathname: string,
  basePath: string,
  cookie?: string,
  extraHeaders: Record<string, string> = {},
): Promise<NextRequest> {
  const { NextRequest: RequestCtor } = await import('next/server');
  const url = new URL(pathname, ORIGIN);
  const init = {
    ...(basePath === ROOT_BASE_PATH ? {} : { nextConfig: { basePath } }),
    ...(cookie === undefined ? {} : { headers: { cookie, ...extraHeaders } }),
  };
  return new RequestCtor(url, init);
}

async function loadProxy(basePath: string, sessionOk = true): Promise<LoadedProxy> {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', basePath);
  const fetchMock = vi.fn(async () => new Response(
    sessionOk ? '{"success":true}' : '{"success":false,"error":"Unauthorized"}',
    { status: sessionOk ? 200 : 401, headers: { 'content-type': 'application/json' } },
  ));
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
  const loaded = await import('@/proxy');
  return { proxy: loaded.proxy, fetchMock };
}

function locationOf(response: Response): string {
  const location = response.headers.get('location');
  if (location === null) throw new Error('response carried no Location header');
  const url = new URL(location, ORIGIN);
  return url.pathname + url.search;
}

describe('proxy session gate', () => {
  it('sends a session-less request for a protected page to the login, not into a page query', async () => {
    const { proxy, fetchMock } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(await buildRequest('/en/contests', ROOT_BASE_PATH));

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe('/en/auth/login?next=%2Fen%2Fcontests');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the locale the caller used', async () => {
    const { proxy } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(await buildRequest('/th/contests', ROOT_BASE_PATH));

    expect(locationOf(response)).toBe('/th/auth/login?next=%2Fth%2Fcontests');
  });

  it('treats a cookie the admin API rejects as no session', async () => {
    const { proxy, fetchMock } = await loadProxy(ROOT_BASE_PATH, false);

    const response = await proxy(
      await buildRequest('/en/contests', ROOT_BASE_PATH, 'session=not-a-token'),
    );

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe('/en/auth/login?next=%2Fen%2Fcontests');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/api/auth/session')).toBe(true);
    expect((init.headers as Record<string, string>).Cookie).toBe('session=not-a-token');
    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(refreshUrl.endsWith('/api/auth/refresh')).toBe(true);
    expect(refreshInit.method).toBe('POST');
    expect((refreshInit.headers as Record<string, string>).Cookie).toBe('session=not-a-token');
  });

  it('silently refreshes an expired access cookie and relays the rotated cookies to browser and SSR', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', ROOT_BASE_PATH);
    const refreshHeaders = new Headers();
    refreshHeaders.append('set-cookie', 'session=rotated-access; Path=/; HttpOnly; SameSite=Lax; Max-Age=900');
    refreshHeaders.append('set-cookie', 'session_refresh=kept-refresh; Path=/; HttpOnly; SameSite=Lax; Max-Age=18000');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        '{"success":false,"error":"Session expired","code":"session_expired"}',
        { status: 401, headers: { 'content-type': 'application/json' } },
      ))
      .mockResolvedValueOnce(new Response('{"success":true}', { status: 200, headers: refreshHeaders }));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
    const { proxy } = await import('@/proxy');

    const response = await proxy(
      await buildRequest(
        '/en/contests',
        ROOT_BASE_PATH,
        'session=stale-access; session_refresh=kept-refresh',
        { 'x-request-id': 'req-refresh-1' },
      ),
    );

    expect(response.status).not.toBe(307);
    expect(response.headers.get('location')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [sessionUrl, sessionInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(sessionUrl.endsWith('/api/auth/session')).toBe(true);
    expect(sessionInit.headers).toEqual({
      Accept: 'application/json',
      Cookie: 'session=stale-access; session_refresh=kept-refresh',
      'X-Request-Id': 'req-refresh-1',
    });
    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(refreshUrl.endsWith('/api/auth/refresh')).toBe(true);
    expect(refreshInit.method).toBe('POST');
    expect(refreshInit.headers).toEqual({
      Accept: 'application/json',
      Cookie: 'session=stale-access; session_refresh=kept-refresh',
      'X-Request-Id': 'req-refresh-1',
    });
    expect(response.headers.getSetCookie()).toEqual([
      'session=rotated-access; Path=/; HttpOnly; SameSite=Lax; Max-Age=900',
      'session_refresh=kept-refresh; Path=/; HttpOnly; SameSite=Lax; Max-Age=18000',
    ]);
    expect(response.headers.get('x-middleware-request-cookie')).toBe('session=rotated-access; session_refresh=kept-refresh');
  });

  it('redirects to login when the single refresh attempt fails', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', ROOT_BASE_PATH);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"success":false}', { status: 401, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response('{"success":false}', { status: 503, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
    const { proxy } = await import('@/proxy');

    const response = await proxy(
      await buildRequest('/th/contests?page=2', ROOT_BASE_PATH, 'session=stale-access; session_refresh=kept-refresh'),
    );

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe('/th/auth/login?next=%2Fth%2Fcontests%3Fpage%3D2');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(refreshUrl.endsWith('/api/auth/refresh')).toBe(true);
    expect(refreshInit.method).toBe('POST');
  });

  it('lets a request with a live session through untouched', async () => {
    const { proxy, fetchMock } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(
      await buildRequest('/en/contests', ROOT_BASE_PATH, 'session=live; cms_refresh=rotate'),
    );

    expect(response.status).not.toBe(307);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats an unreachable admin API as no session', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', ROOT_BASE_PATH);
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    }));
    vi.resetModules();
    const { proxy } = await import('@/proxy');

    const response = await proxy(
      await buildRequest('/en/contests', ROOT_BASE_PATH, 'session=live'),
    );

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe('/en/auth/login?next=%2Fen%2Fcontests');
  });

  it('never gates the auth routes themselves', async () => {
    const { proxy, fetchMock } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(await buildRequest('/en/auth/login', ROOT_BASE_PATH));

    expect(response.status).not.toBe(307);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still resolves the locale before gating, so a bare path is not sent to login', async () => {
    const { proxy } = await loadProxy(ROOT_BASE_PATH);

    const response = await proxy(await buildRequest('/contests', ROOT_BASE_PATH));

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe('/en/contests');
  });

  it('carries the base path on the redirect it emits', async () => {
    const { proxy } = await loadProxy(BETA_BASE_PATH);

    const response = await proxy(await buildRequest('/en/contests', BETA_BASE_PATH));

    expect(locationOf(response)).toBe('/beta/en/auth/login?next=%2Fen%2Fcontests');
  });
});
