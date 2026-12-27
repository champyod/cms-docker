import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAFT_PREFIX, PENDING_PREFIX } from '@/lib/auth/authCoordinator';

/**
 * Signing out is a state change, so it must not happen on a GET (F-205).
 *
 * A GET answers the confirmation form without touching the session; a POST is accepted only from
 * the panel's own origin and then clears both the local cookie and the admin API session cookies.
 */

const PANEL_ORIGIN = 'http://localhost:3000';
const OTHER_ORIGIN = 'https://attacker.example';

type SignoutRoute = typeof import('@/app/[locale]/auth/signout/route');

interface SignoutResult {
  readonly response?: Response;
  readonly fetchMock: ReturnType<typeof vi.fn>;
}

async function signOut(
  method: 'GET' | 'POST',
  locale: string,
  headers: Record<string, string> = {},
): Promise<SignoutResult> {
  vi.resetModules();
  const responseHeaders = new Headers({ 'content-type': 'application/json' });
  responseHeaders.append('set-cookie', 'cms_refresh=; Path=/; Max-Age=0');
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: responseHeaders,
  }));
  vi.stubGlobal('fetch', fetchMock);
  const route: SignoutRoute = await import('@/app/[locale]/auth/signout/route');
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL(`/${locale}/auth/signout`, PANEL_ORIGIN), {
    method,
    headers,
  });
  const params = Promise.resolve({ locale });
  const response = method === 'GET'
    ? await route.GET(request, { params })
    : await route.POST(request, { params });
  return { response, fetchMock };
}

const SAME_ORIGIN_POST = { origin: PANEL_ORIGIN, host: 'localhost:3000' };

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sign-out is a POST, not a link target', () => {
  it('answers a GET with the confirmation form and keeps the session', async () => {
    const { response, fetchMock } = await signOut('GET', 'en', SAME_ORIGIN_POST);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toContain('text/html');
  });

  it('offers a same-origin POST form as the only way to sign out', async () => {
    const { response } = await signOut('GET', 'th', SAME_ORIGIN_POST);
    const body = await response?.text();

    expect(body).toContain('<form');
    expect(body).toContain('method="post"');
    expect(body).toContain('action="/th/auth/signout"');
    expect(body).toContain('type="submit"');
  });

  it('clears the client draft and pending-action registry when the form submits', async () => {
    const { response } = await signOut('GET', 'en', SAME_ORIGIN_POST);
    const body = await response?.text();

    expect(body).toContain(DRAFT_PREFIX);
    expect(body).toContain(PENDING_PREFIX);
    expect(body).toContain("form.addEventListener('submit'");
    expect(body).toContain('sessionStorage.removeItem');
  });

  it('falls back to the default locale for an unserved segment', async () => {
    const { response } = await signOut('GET', 'robots.txt', SAME_ORIGIN_POST);

    expect(await response?.text()).toContain('action="/en/auth/signout"');
  });
});

describe('sign-out POST origin check', () => {
  it('signs a same-origin POST out', async () => {
    const { response, fetchMock } = await signOut('POST', 'en', {
      ...SAME_ORIGIN_POST,
      cookie: 'session=next-token; cms_refresh=refresh-token',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response?.status).toBe(307);
    const location = response?.headers.get('location');
    expect(location).not.toBeNull();
    expect(new URL(location ?? '', PANEL_ORIGIN).pathname).toBe('/en/auth/login');
    const cookies = response?.headers.getSetCookie() ?? [];
    expect(cookies.some((cookie) => cookie.startsWith('cms_refresh=;'))).toBe(true);
    expect(cookies.some((cookie) => cookie.startsWith('session=;'))).toBe(true);
  });

  it('accepts the origin the front proxy forwarded', async () => {
    const { response, fetchMock } = await signOut('POST', 'th', {
      origin: 'https://admin.example.test',
      host: '0.0.0.0:3000',
      'x-forwarded-host': 'admin.example.test',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL(response?.headers.get('location') ?? '', PANEL_ORIGIN).pathname).toBe('/th/auth/login');
  });

  it.each([
    ['no Origin', { host: 'localhost:3000' }],
    ['a foreign Origin', { origin: OTHER_ORIGIN, host: 'localhost:3000' }],
    ['a null Origin', { origin: 'null', host: 'localhost:3000' }],
  ])('refuses %s and keeps the session', async (_label, headers) => {
    const { response, fetchMock } = await signOut('POST', 'en', headers);

    expect(response?.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a same-origin Origin that the browser marked cross-site', async () => {
    const { response, fetchMock } = await signOut('POST', 'en', {
      ...SAME_ORIGIN_POST,
      'sec-fetch-site': 'cross-site',
    });

    expect(response?.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an Origin whose host is not the request host', async () => {
    const { response, fetchMock } = await signOut('POST', 'en', {
      origin: 'http://localhost:3001',
      host: 'localhost:3000',
    });

    expect(response?.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
