import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * One unauthorized condition, one body.
 *
 * F-010: the api-utils gate answered `{"error":"Unauthorized"}` (24 B) while a service refusal came
 * back through apiError as `{"success":false,"error":"Unauthorized"}` (40 B), so a client keying on
 * `success` had to treat one unauthenticated answer as a different failure from the other. The test
 * walks the whole /api surface anonymously: every gated route must answer the same bytes, and 403
 * must stay 403 rather than collapsing into 401.
 */

// Next bundles these marker packages itself; the node test runner has no copy to resolve.
vi.mock('server-only', () => ({}));
vi.mock('client-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ host: 'localhost:3000' }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const API_ROOT = join(process.cwd(), 'src', 'app', 'api');
const ORIGIN = 'http://localhost:3000';
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** The one body every gated route owes an anonymous caller, byte for byte. */
const UNAUTHORIZED_BODY = '{"success":false,"error":"Unauthorized"}';

type RouteModule = Record<string, unknown>;

interface CallResult {
  readonly path: string;
  readonly method: string;
  readonly status: number;
  readonly body: string;
}

function routePaths(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'route.ts') {
        const path = full.slice(API_ROOT.length).replace(/\/route\.ts$/, '');
        found.push(path === '' ? '/' : path);
      }
    }
  };
  walk(API_ROOT);
  return found.sort();
}

/** A stream keeps the response open; its gate is exercised by the SSE suites, not here. */
function isStream(path: string): boolean {
  return path.endsWith('/stream');
}

function paramsFor(path: string): Record<string, string> {
  return { id: '1', name: 'x', operationId: '1', testcaseId: '1', user: '1', token: 'x' };
}

async function callRoute(path: string, method: string): Promise<CallResult | undefined> {
  const module = (await import(`@/app/api${path}/route`)) as RouteModule;
  const handler = module[method];
  if (typeof handler !== 'function') return undefined;
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL(`/api${path === '/' ? '' : path}`, ORIGIN), {
    method,
    ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }),
  });
  const response = (await (handler as (req: unknown, ctx: unknown) => Promise<Response>)(request, {
    params: Promise.resolve(paramsFor(path)),
  })) as Response;
  return { path, method, status: response.status, body: await response.text() };
}

/**
 * The two batch writers still refuse an anonymous caller from inside the service, after the body is
 * parsed; F-206's leaf (fix/L07) moves that gate ahead of the parse. Listed here so the exemption is
 * a named, checkable fact rather than a silently weaker loop.
 */
const PARSE_BEFORE_AUTH = new Set(['/contests/batch POST', '/tasks/batch POST']);

describe('anonymous /api refusals', () => {
  it('answers every gated route with the same 401 body', { timeout: 60000 }, async () => {
    const results: CallResult[] = [];
    for (const path of routePaths().filter((path) => !isStream(path))) {
      for (const method of METHODS) {
        const result = await callRoute(path, method);
        if (result !== undefined) results.push(result);
      }
    }

    const exempt = results.filter((result) => PARSE_BEFORE_AUTH.has(`${result.path} ${result.method}`));
    expect(exempt.map((result) => `${result.path} ${result.method}`).sort()).toEqual([...PARSE_BEFORE_AUTH].sort());

    expect(results.length).toBeGreaterThan(55);
    const wrong = results
      .filter((result) => !PARSE_BEFORE_AUTH.has(`${result.path} ${result.method}`))
      .filter((result) => result.status !== 401 || result.body !== UNAUTHORIZED_BODY);
    expect(wrong).toEqual([]);
  });

  it('keeps the two routes the finding compared byte-identical', async () => {
    const users = await callRoute('/users', 'GET');
    const diagnostics = await callRoute('/tasks/[id]/diagnostics', 'GET');

    expect(users?.status).toBe(401);
    expect(diagnostics?.status).toBe(401);
    expect(users?.body).toBe(diagnostics?.body);
  });

  it('keeps 403 a distinct refusal, in the same body shape', async () => {
    vi.resetModules();
    vi.doMock('@/lib/auth', async (importOriginal) => ({
      ...(await importOriginal<typeof import('@/lib/auth')>()),
      getSession: async () => ({ userId: '7', username: 'ada' }),
    }));
    vi.doMock('@/lib/permissions', () => ({ getFreshPermissions: async () => new Set<string>() }));
    const { verifyApiPermission } = await import('@/lib/api-utils');

    const result = await verifyApiPermission('user:list');

    expect(result.authorized).toBe(false);
    expect(result.response?.status).toBe(403);
    expect(await result.response?.text()).toBe(
      '{"success":false,"error":"Forbidden: Missing user:list permission"}',
    );
    vi.doUnmock('@/lib/auth');
    vi.doUnmock('@/lib/permissions');
  });
});
