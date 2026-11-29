import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';

/**
 * An admin credential is stored one way only: a bcrypt hash at the cost the CMS core already uses.
 *
 * F-104 recorded two reversible halves in the panel. The plaintext mode is gone from the admin paths,
 * but the shared formatter still accepts `plaintext:<raw>` and still hashes at cost 10 while the core
 * stores cost 12, so a database read stays a credential read for any caller that reaches the mode.
 * The regression below pins the admin writer to one shape and the session cookie to Secure-by-default.
 */

const STORED_PREFIX = 'bcrypt:';
const SALT_COST = /^\$2[abxy]\$(\d{2})\$/;
const STORED_HASH = /^\$2[abxy]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const CORE_BCRYPT_COST = 12;
const ADMIN_PASSWORD = 'correct horse battery staple';

function costOf(stored: string): number {
  const match = SALT_COST.exec(stored.slice(STORED_PREFIX.length));
  if (match === null) throw new Error(`not a bcrypt hash: ${stored.slice(0, 7)}`);
  return Number(match[1]);
}

describe('admin credential writer', () => {
  it('hashes a raw admin password at the cost the CMS core uses', async () => {
    const { formatAdminCredential } = await import('@/lib/password-format');

    const stored = await formatAdminCredential(ADMIN_PASSWORD);

    expect(stored.startsWith(STORED_PREFIX)).toBe(true);
    expect(stored).not.toContain(ADMIN_PASSWORD);
    expect(costOf(stored)).toBe(CORE_BCRYPT_COST);
    await expect(
      bcrypt.compare(ADMIN_PASSWORD, stored.slice(STORED_PREFIX.length)),
    ).resolves.toBe(true);
  });

  it.each([
    ['plaintext:hunter2', 'a plaintext store'],
    [`bcrypt:${'$2b$12$'}${'a'.repeat(53)}`, 'a prefixed hash'],
    [`${'$2a$12$'}${'a'.repeat(53)}`, 'a bare hash'],
  ])('refuses %s, which is a stored form and not a raw password', async (raw) => {
    const { formatAdminCredential } = await import('@/lib/password-format');

    await expect(formatAdminCredential(raw)).rejects.toThrow(/raw password/);
  });

  it('never produces a revealable plaintext credential', async () => {
    const { formatAdminCredential } = await import('@/lib/password-format');

    const stored = await formatAdminCredential('hunter2');

    expect(stored.startsWith('plaintext:')).toBe(false);
    expect(stored).not.toBe('hunter2');
  });
});

describe('the create-admin action', () => {
  interface CreateResult {
    success: boolean;
    error?: string;
  }
  type CreateAdmin = (data: Record<string, unknown>) => Promise<CreateResult>;

  async function loadCreateAdmin(): Promise<{
    createAdmin: CreateAdmin;
    written: Record<string, unknown>[];
  }> {
    const written: Record<string, unknown>[] = [];
    const admins = {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => {
        written.push(args.data);
        return { id: 9 };
      }),
      findUnique: vi.fn(async () => null),
    };
    vi.doMock('@/lib/permissions', async () => {
      const actual = await vi.importActual<typeof import('@/lib/permissions')>('@/lib/permissions');
      return {
        ...actual,
        ensurePermission: vi.fn(async () => undefined),
        getPermissions: vi.fn(async () => new Set<string>(['all:all'])),
        invalidateAccessCache: vi.fn(),
      };
    });
    vi.doMock('@/lib/auth', () => ({
      getSession: vi.fn(async () => ({ userId: '1', username: 'caller' })),
    }));
    vi.doMock('@/lib/prisma', () => ({
      getAdminSecurityClient: () => ({ admins }),
      getAdminReadClient: () => ({ admins }),
      hasAdminSecurityRole: () => true,
      prisma: { admins },
    }));
    vi.doMock('@/lib/audit', () => ({
      recordAudit: vi.fn(async () => undefined),
      recordRefusal: vi.fn(async () => undefined),
    }));
    vi.doMock('next/cache', () => ({ revalidatePath: vi.fn() }));

    const { createAdmin } = await import('@/app/actions/admins');
    return { createAdmin: createAdmin as unknown as CreateAdmin, written };
  }

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('stores a bcrypt hash even when the payload asks for plaintext', async () => {
    const { createAdmin, written } = await loadCreateAdmin();

    await createAdmin({
      name: 'Ada',
      username: 'ada',
      password: 'hunter2',
      passwordKind: 'plaintext',
    });

    expect(written).toHaveLength(1);
    const stored = String(written[0]?.authentication);
    expect(stored.startsWith(STORED_PREFIX)).toBe(true);
    expect(stored).not.toContain('hunter2');
    expect(costOf(stored)).toBe(CORE_BCRYPT_COST);
  });
});

describe('the session cookie without COOKIE_SECURE', () => {
  async function cookieOptionsWithUnsetEnv(): Promise<Record<string, unknown>> {
    vi.resetModules();
    for (const mocked of ['@/lib/auth', '@/lib/permissions', '@/lib/audit', 'next/cache']) {
      vi.doUnmock(mocked);
    }
    vi.stubEnv('AUTH_SECRET', 'panel-auth-l19-suite-secret');
    delete process.env.COOKIE_SECURE;
    const setCalls: unknown[][] = [];
    vi.doMock('next/headers', () => ({
      cookies: async () => ({
        set: (...args: unknown[]) => {
          setCalls.push(args);
        },
        get: () => undefined,
        delete: () => undefined,
      }),
    }));
    vi.doMock('@/lib/prisma', () => ({ prisma: { admins: { findUnique: vi.fn(async () => null) } } }));
    vi.doMock('@/lib/db-actor', () => ({
      withActor: async <T>(_context: unknown, work: () => Promise<T>): Promise<T> => work(),
      SYSTEM_IDENTITIES: { AUTH: 'system:auth' },
    }));
    vi.doMock('@/lib/session-token', () => ({
      SESSION_COOKIE_NAME: 'session',
      SESSION_COOKIE_PATH: '/',
      SESSION_DURATION_MS: 1000,
      SESSION_REFRESH_INTERVAL_MS: 100,
      encrypt: vi.fn(async () => 'signed-token'),
      decrypt: vi.fn(async () => null),
      readSessionClaims: vi.fn(async () => null),
    }));

    const { createSession } = await import('@/lib/auth');
    await createSession('7', 'ada');
    vi.unstubAllEnvs();

    return (setCalls[0]?.[2] ?? {}) as Record<string, unknown>;
  }

  it('still carries Secure', async () => {
    const options = await cookieOptionsWithUnsetEnv();

    expect(options.secure).toBe(true);
  });

  it('keeps HttpOnly and SameSite=Lax beside it', async () => {
    const options = await cookieOptionsWithUnsetEnv();

    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('lax');
  });
});
