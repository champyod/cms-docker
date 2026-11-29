import { describe, expect, it, vi } from 'vitest';

/**
 * Signing out is a state change, so it must not happen on a GET (F-205).
 *
 * A cross-site top-level navigation — one link, or an `<img>`-free anchor a stranger can put
 * anywhere — used to clear `session`, because the route exported only a GET handler and route
 * handlers run no Origin validation. The regression below holds both halves: a GET reaches the
 * button without touching the cookie, and a POST is accepted only from the panel's own origin.
 */

const PANEL_ORIGIN = 'http://localhost:3000';
const OTHER_ORIGIN = 'https://attacker.example';

class RedirectSignal extends Error {
  constructor(readonly target: string) {
    super(`redirect: ${target}`);
  }
}

type SignoutRoute = typeof import('@/app/[locale]/auth/signout/route');

interface SignoutResult {
  readonly response?: Response;
  readonly redirectTarget?: string;
  readonly deleteSession: ReturnType<typeof vi.fn>;
}

async function loadRoute(): Promise<{ route: SignoutRoute; deleteSession: ReturnType<typeof vi.fn> }> {
  vi.resetModules();
  const deleteSession = vi.fn(async () => undefined);
  vi.doMock('@/lib/auth', () => ({ deleteSession }));
  vi.doMock('next/navigation', () => ({
    redirect: (target: string) => {
      throw new RedirectSignal(target);
    },
  }));
  return {
    route: await import('@/app/[locale]/auth/signout/route'),
    deleteSession,
  };
}

async function signOut(
  method: 'GET' | 'POST',
  locale: string,
  headers: Record<string, string> = {},
): Promise<SignoutResult> {
  const { route, deleteSession } = await loadRoute();
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL(`/${locale}/auth/signout`, PANEL_ORIGIN), {
    method,
    headers,
  });
  const params = Promise.resolve({ locale });
  try {
    const response =
      method === 'GET'
        ? await route.GET(request, { params })
        : await route.POST(request, { params });
    return { response, deleteSession };
  } catch (error) {
    if (error instanceof RedirectSignal) return { redirectTarget: error.target, deleteSession };
    throw error;
  }
}

const SAME_ORIGIN_POST = { origin: PANEL_ORIGIN, host: 'localhost:3000' };

describe('sign-out is a POST, not a link target', () => {
  it('answers a GET with the confirmation form and keeps the session', async () => {
    const { response, deleteSession } = await signOut('GET', 'en', SAME_ORIGIN_POST);

    expect(deleteSession).not.toHaveBeenCalled();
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

  it('falls back to the default locale for an unserved segment', async () => {
    const { response } = await signOut('GET', 'robots.txt', SAME_ORIGIN_POST);

    expect(await response?.text()).toContain('action="/en/auth/signout"');
  });
});

describe('sign-out POST origin check', () => {
  it('signs a same-origin POST out', async () => {
    const { redirectTarget, deleteSession } = await signOut('POST', 'en', SAME_ORIGIN_POST);

    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(redirectTarget).toBe('/en/auth/login');
  });

  it('accepts the origin the front proxy forwarded', async () => {
    const { redirectTarget, deleteSession } = await signOut('POST', 'th', {
      origin: 'https://admin.example.test',
      host: '0.0.0.0:3000',
      'x-forwarded-host': 'admin.example.test',
    });

    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(redirectTarget).toBe('/th/auth/login');
  });

  it.each([
    ['no Origin', { host: 'localhost:3000' }],
    ['a foreign Origin', { origin: OTHER_ORIGIN, host: 'localhost:3000' }],
    ['a null Origin', { origin: 'null', host: 'localhost:3000' }],
  ])('refuses %s and keeps the session', async (_label, headers) => {
    const { response, deleteSession } = await signOut('POST', 'en', headers);

    expect(response?.status).toBe(403);
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('refuses a same-origin Origin that the browser marked cross-site', async () => {
    const { response, deleteSession } = await signOut('POST', 'en', {
      ...SAME_ORIGIN_POST,
      'sec-fetch-site': 'cross-site',
    });

    expect(response?.status).toBe(403);
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('refuses an Origin whose host is not the request host', async () => {
    const { response, deleteSession } = await signOut('POST', 'en', {
      origin: 'http://localhost:3001',
      host: 'localhost:3000',
    });

    expect(response?.status).toBe(403);
    expect(deleteSession).not.toHaveBeenCalled();
  });
});
