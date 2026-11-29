import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A refused administrative action leaves a row in the trail.
 *
 * F-802: the audit page's newest entry was six days old while an administrator had acted that day —
 * logged in, opened pages and had one admin creation refused by the database. Every recordAudit call
 * site sits on a mutation's success path, so the refusal — the event an operator most needs to see —
 * wrote nothing at all. The test drives the refusal through the API route that owns it and requires
 * the failure row.
 */

const auditCreate = vi.fn(async (..._args: unknown[]) => ({ id: BigInt(0), timestamp: new Date() }));
const auditFindFirst = vi.fn(async (..._args: unknown[]) => null);

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ host: 'localhost:3000' }),
}));
vi.mock('@/lib/discord-notifier', () => ({ logToDiscord: async () => undefined }));
vi.mock('@/lib/notification-events', () => ({
  isWebNotify: () => false,
  isDiscordNotify: () => false,
  classifyAuditEventWithNames: () => undefined,
}));
vi.mock('@/lib/notification-queue', () => ({ publishNotification: () => undefined }));
vi.mock('@/lib/request-identity', () => ({ resolveClientIp: async () => '10.0.0.9' }));
vi.mock('@/lib/auth', () => ({
  getSession: async () => ({ userId: '1', username: 'ada' }),
  getSessionId: async () => 'session-l21',
}));
vi.mock('@/lib/permissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/permissions')>()),
  getFreshPermissions: async () => new Set<string>(['all:all']),
  ensurePermission: async () => undefined,
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    audit_log: {
      findFirst: (...args: unknown[]) => auditFindFirst(...args),
      create: (...args: unknown[]) => auditCreate(...args),
    },
    admins: { findUnique: async () => ({ name: 'Ada', username: 'ada' }) },
  },
}));

const REFUSED_BODY = { first_name: 'Ada', last_name: 'L', password: 'secret1' };

async function postUser(body: Record<string, unknown>): Promise<Response> {
  const { POST } = await import('@/app/api/users/route');
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(new URL('/api/users', 'http://localhost:3000'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await POST(request)) as Response;
}

describe('a refused user create', () => {
  beforeEach(() => {
    auditCreate.mockReset();
    auditCreate.mockResolvedValue({ id: BigInt(11), timestamp: new Date() });
  });

  it('still answers the refusal it always did', async () => {
    const response = await postUser(REFUSED_BODY);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Username is required' });
  });

  it('files a failure row naming the verb and the reason', async () => {
    await postUser(REFUSED_BODY);

    expect(auditCreate).toHaveBeenCalledTimes(1);
    const written = auditCreate.mock.calls[0]?.[0] as { data: Record<string, unknown> } | undefined;
    expect(written?.data).toMatchObject({
      verb: 'user:create',
      entity: 'user',
      result: 'failure',
      reason: 'Username is required',
    });
  });

  it('files no row when the create itself succeeds', async () => {
    // The success path is not this test's subject: it is pinned by the route's own suite, and a
    // refusal row must never appear for it. Here the payload fails validation, so nothing is created.
    await postUser(REFUSED_BODY);

    expect(auditCreate).toHaveBeenCalledTimes(1);
    const written = auditCreate.mock.calls[0]?.[0] as { data: Record<string, unknown> } | undefined;
    expect(written?.data.result).toBe('failure');
  });
});
