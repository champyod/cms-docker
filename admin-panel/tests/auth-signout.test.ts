import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '@/lib/locales';
import { ROUTE_REGISTRY, visibleRoutes } from '@/lib/navigation/registry';
import { buildRoute } from '@/lib/navigation/routes';
import type { NavigationSurface } from '@/lib/navigation/types';

type SignoutRoute = typeof import('@/app/[locale]/auth/signout/route');

const ORIGIN = 'http://localhost:3000';
const PALETTE_SOURCE = readFileSync(
  join(__dirname, '..', 'src', 'components', 'palette', 'CommandPalette.tsx'),
  'utf8',
);

const NAVIGATION_SURFACES: readonly NavigationSurface[] = [
  'sidebar', 'mobile-primary', 'mobile-more', 'palette',
  'search', 'shortcuts', 'tabs', 'breadcrumbs',
];

interface SignoutCall {
  readonly response: Response;
  readonly fetchMock: ReturnType<typeof vi.fn>;
}

async function callSignout(
  locale: string,
  headers: Record<string, string> = {
    origin: ORIGIN,
    host: 'localhost:3000',
    cookie: 'session=next-token; cms_refresh=refresh-token',
  },
): Promise<SignoutCall> {
  const setCookies = [
    'cms_refresh=; Path=/; Max-Age=0',
    'session=; Path=/; Max-Age=0',
  ];
  const responseHeaders = new Headers({ 'content-type': 'application/json' });
  for (const cookie of setCookies) responseHeaders.append('set-cookie', cookie);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: responseHeaders,
  }));
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
  const route: SignoutRoute = await import('@/app/[locale]/auth/signout/route');
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL(`/${locale}/auth/signout`, ORIGIN), {
    method: 'POST',
    headers,
  });
  const response = await route.POST(request, { params: Promise.resolve({ locale }) });
  return { response, fetchMock };
}

function redirectPathname(response: Response): string {
  const location = response.headers.get('location');
  if (location === null) throw new Error('signout response carried no Location header');
  return new URL(location, ORIGIN).pathname;
}

function clearedCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signout locale resolution', () => {
  it.each([...SUPPORTED_LOCALES])('keeps the supported locale %s', async (locale: Locale) => {
    const { response } = await callSignout(locale);
    expect(redirectPathname(response)).toBe(`/${locale}/auth/login`);
    expect(clearedCookies(response).some((cookie) => cookie.startsWith('session=;'))).toBe(true);
  });

  it.each(['fr', 'EN', 'e', 'en-GB', ''])(
    'falls back to DEFAULT_LOCALE for the unresolved segment %j',
    async (candidate) => {
      const { response } = await callSignout(candidate);
      expect(redirectPathname(response)).toBe(`/${DEFAULT_LOCALE}/auth/login`);
      expect(clearedCookies(response).some((cookie) => cookie.startsWith('session=;'))).toBe(true);
    },
  );

  it('redirects rather than renders, with a same-origin Location', async () => {
    const { response } = await callSignout('th');
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location') ?? '', ORIGIN).origin).toBe(ORIGIN);
  });

  it('pins the default locale as a member of the supported set', () => {
    expect(SUPPORTED_LOCALES).toContain<Locale>(DEFAULT_LOCALE);
  });
});

describe('signout clears both the panel and the admin API session', () => {
  it('posts to the admin API logout with the request cookie and relays its cleared cookies', async () => {
    const { response, fetchMock } = await callSignout('en');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/api/auth/logout')).toBe(true);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Cookie).toBe(
      'session=next-token; cms_refresh=refresh-token',
    );
    const cookies = clearedCookies(response);
    expect(cookies.some((cookie) => cookie.startsWith('cms_refresh=;'))).toBe(true);
    expect(cookies.some((cookie) => cookie.startsWith('session=;') && cookie.includes('Path=/'))).toBe(true);
  });

  it('clears the local session cookie with the path it was written with', async () => {
    const { response } = await callSignout('en');
    const localCookie = clearedCookies(response).find((cookie) => cookie.startsWith('session=;'));
    expect(localCookie).toBeDefined();
    expect(localCookie).toContain('Path=/');
    expect(localCookie).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('still clears the local cookie when the admin API logout cannot be reached', async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    vi.stubGlobal('fetch', fetchMock);
    const route: SignoutRoute = await import('@/app/[locale]/auth/signout/route');
    const { NextRequest } = await import('next/server');
    const response = await route.POST(
      new NextRequest(new URL('/en/auth/signout', ORIGIN), {
        method: 'POST',
        headers: { origin: ORIGIN, host: 'localhost:3000', cookie: 'session=next-token' },
      }),
      { params: Promise.resolve({ locale: 'en' }) },
    );
    expect(redirectPathname(response)).toBe('/en/auth/login');
    expect(clearedCookies(response).some((cookie) => cookie.startsWith('session=;'))).toBe(true);
  });

  it('refuses a foreign-origin POST before contacting the admin API', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn());
    const route: SignoutRoute = await import('@/app/[locale]/auth/signout/route');
    const { NextRequest } = await import('next/server');
    const response = await route.POST(
      new NextRequest(new URL('/en/auth/signout', ORIGIN), {
        method: 'POST',
        headers: { origin: 'https://evil.example', host: 'localhost:3000' },
      }),
      { params: Promise.resolve({ locale: 'en' }) },
    );
    expect(response.status).toBe(403);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe('palette sign-out handoff', () => {
  it('no longer imports the logout Server Action', () => {
    expect(PALETTE_SOURCE).not.toContain('@/app/actions/auth');
    expect(PALETTE_SOURCE).not.toMatch(/\blogout\b/);
  });

  it('resolves the destination from the frozen registry instead of a palette literal', () => {
    expect(PALETTE_SOURCE).toContain("buildRoute(locale, 'auth.signout')");
    expect(PALETTE_SOURCE).not.toContain('SIGNOUT_PATH');
    expect(PALETTE_SOURCE).not.toContain('buildLocaleHref');
    expect(PALETTE_SOURCE).not.toContain('/auth/signout');
  });

  it('builds the locale-preserving URL the palette navigates to', () => {
    expect(buildRoute('en', 'auth.signout')).toBe('/en/auth/signout');
    expect(buildRoute('th', 'auth.signout')).toBe('/th/auth/signout');
  });

  it('declares auth.signout once, requirement-free, on no navigation surface', () => {
    const declared = ROUTE_REGISTRY.filter((route) => route.id === 'auth.signout');
    expect(declared).toHaveLength(1);
    expect(declared[0]?.path).toBe('/auth/signout');
    expect(declared[0]?.enabled).toBe(false);
    expect(declared[0]?.surfaces).toEqual([]);
    expect(declared[0]?.permission).toEqual({});
    for (const surface of NAVIGATION_SURFACES) {
      const visible = visibleRoutes(new Set(['all:all']), surface).map((route) => route.id);
      expect(visible, surface).not.toContain('auth.signout');
    }
  });
});
