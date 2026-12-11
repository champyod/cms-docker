import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Authorization before the body, and a refusal before an anonymous action runs.
 *
 * F-206: three write routes parsed the JSON body before the permission check, so an unauthenticated
 * malformed body answered 500 "An unexpected error occurred" instead of 401. F-105: a server-action
 * POST reached the action decoder with no session, and the caller got a 500 with a digest.
 *
 * The body ordering is proven on the three route modules; the action refusal is proven on the proxy,
 * which is the one surface that sees an action POST before anything executes.
 */

vi.mock('server-only', () => ({}));
vi.mock('client-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ host: 'localhost:3000' }),
}));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getSession: async () => null,
}));

const ORIGIN = 'http://localhost:3000';
const MALFORMED_BODY = 'not-json';

type RouteModule = {
  POST?: (req: unknown, ctx?: unknown) => Promise<Response>;
  PUT?: (req: unknown, ctx?: unknown) => Promise<Response>;
};

interface Call {
  readonly status: number;
  readonly body: string;
}

async function callWithMalformedBody(
  path: string,
  method: 'POST' | 'PUT',
): Promise<Call> {
  const routeModule = (await import(`@/app/api${path}/route`)) as RouteModule;
  const handler = routeModule[method];
  if (handler === undefined) throw new Error(`${method} ${path} exports no handler`);
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL(`/api${path}`, ORIGIN), {
    method,
    body: MALFORMED_BODY,
    headers: { 'content-type': 'application/json' },
  });
  const response = (await handler(request, { params: Promise.resolve({ id: '1' }) })) as Response;
  return { status: response.status, body: await response.text() };
}

describe('write routes authorize before they parse', () => {
  it.each([
    ['/contests', 'POST'],
    ['/tasks', 'POST'],
    ['/tasks/[id]', 'PUT'],
  ] as const)('%s %s answers 401 for an anonymous malformed body', async (path, method) => {
    const result = await callWithMalformedBody(path, method);

    expect(result.status).toBe(401);
    // Why this second assertion: the defect was not only the status, it was answering as a fault.
    expect(result.body).not.toContain('unexpected error');
  });
});

describe('the proxy refuses an anonymous server action', () => {
  beforeAll(() => {
    vi.stubEnv('AUTH_SECRET', 'panel-api-l07-suite-secret');
  });

  interface ProxyResult {
    readonly status: number;
    readonly body: string;
    readonly location: string | null;
    readonly contentType: string | null;
  }

  async function runProxy(
    path: string,
    init: { method?: string; headers?: Record<string, string>; cookie?: string },
  ): Promise<ProxyResult> {
    vi.resetModules();
    vi.doMock('@/lib/auth', () => ({ slideSessionCookie: async () => undefined }));
    const { proxy } = await import('@/proxy');
    const { NextRequest } = await import('next/server');
    const headers: Record<string, string> = { ...init.headers };
    if (init.cookie !== undefined) headers.cookie = init.cookie;
    const request = new NextRequest(new URL(path, ORIGIN), {
      method: init.method ?? 'GET',
      headers,
    });
    const response = await proxy(request);
    return {
      status: response.status,
      body: await response.text(),
      location: response.headers.get('location'),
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

  it('answers 401 instead of handing an action client a redirect', async () => {
    const result = await runProxy('/en/administration/admins', {
      method: 'POST',
      headers: { 'next-action': 'abc123', 'content-type': 'text/plain;charset=UTF-8', origin: ORIGIN },
    });

    expect(result.status).toBe(401);
    expect(result.body).toBe('{"success":false,"error":"Unauthorized"}');
  });

  it('lets a signed-in action POST through', async () => {
    const cookie = await mintSessionCookie();
    const result = await runProxy('/en/administration/admins', {
      method: 'POST',
      headers: { 'next-action': 'abc123', origin: ORIGIN },
      cookie,
    });

    expect(result.status).not.toBe(401);
  });

  it('keeps the login action reachable anonymously', async () => {
    const result = await runProxy('/en/auth/login', {
      method: 'POST',
      headers: { 'next-action': 'abc123', origin: ORIGIN },
    });

    expect(result.status).not.toBe(401);
  });

  it('still redirects an anonymous page navigation to the login', async () => {
    const result = await runProxy('/en/dashboard', {});

    expect(result.status).toBe(307);
    expect(result.location).toContain('/en/auth/login');
  });
});
