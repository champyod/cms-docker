import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A failed "Add Admin" must say nothing about the database, and a role that cannot write must refuse.
 *
 * F-801: the deployed panel answered a refused insert with the driver's own text — a `prisma.` call
 * site and `PostgresError ... 42501` in the browser — and the role it connects as cannot INSERT into
 * `admins`, so the documented flow is broken. The regression below drives the action three ways: a
 * database refusal, a privilege denial, and a role that was never provisioned.
 */

const REFUSAL = 'Could not create the admin account.';
const OPERATOR_TEXT = /prisma\.|PostgresError|ConnectorError|SQLSTATE|42501|pg_/;
const ROLE = 'cms_admin_account_security';
const INSERT_GRANT = `GRANT INSERT (username, authentication, enabled, name) ON public.admins TO ${ROLE};`;
const SEQUENCE_GRANT = `GRANT USAGE ON SEQUENCE public.admins_id_seq TO ${ROLE};`;
const ROLE_ENV = 'ADMIN_SECURITY_DATABASE_URL';

interface CreateResult {
  success: boolean;
  error?: string;
}

type CreateAdmin = (data: Record<string, unknown>) => Promise<CreateResult>;

interface Harness {
  readonly createAdmin: CreateAdmin;
  readonly securityCreate: ReturnType<typeof vi.fn>;
  readonly broadCreate: ReturnType<typeof vi.fn>;
  readonly audit: ReturnType<typeof vi.fn>;
  readonly refusals: Record<string, unknown>[];
}

function ormError(): Error {
  return Object.assign(
    new Error(
      'Invalid `prisma.admins.create()` invocation: PostgresError: permission denied for table admins SQLSTATE 42501',
    ),
    { code: 'P2010', meta: { code: '42501' } },
  );
}

async function loadCreateAdmin(
  createImplementation: () => Promise<{ id: number }>,
  roleConfigured = true,
): Promise<Harness> {
  const securityCreate = vi.fn(createImplementation);
  const broadCreate = vi.fn(createImplementation);
  const audit = vi.fn(async () => undefined);
  const refusals: Record<string, unknown>[] = [];

  const securityClient = { admins: { create: securityCreate, findUnique: vi.fn(async () => null) } };
  const broadClient = { admins: { create: broadCreate, findUnique: vi.fn(async () => null) } };

  vi.resetModules();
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
  // The role's constants stay the real ones: the operator step this suite asserts is the text the
  // deployment would paste, not a copy of it that could drift here.
  vi.doMock('@/lib/prisma', async () => {
    const actual = await vi.importActual<typeof import('@/lib/prisma')>('@/lib/prisma');
    return {
      ...actual,
      getAdminSecurityClient: () => securityClient,
      getAdminReadClient: () => broadClient,
      hasAdminSecurityRole: () => roleConfigured,
      prisma: broadClient,
    };
  });
  vi.doMock('@/lib/audit', () => ({
    recordAudit: audit,
    recordRefusal: vi.fn(async (entry: Record<string, unknown>) => {
      refusals.push(entry);
    }),
  }));
  vi.doMock('next/cache', () => ({ revalidatePath: vi.fn() }));

  const { createAdmin } = await import('@/app/actions/admins');
  return {
    createAdmin: createAdmin as unknown as CreateAdmin,
    securityCreate,
    broadCreate,
    audit,
    refusals,
  };
}

const NEW_ADMIN = { name: 'Ada', username: 'ada', password: 'correct horse battery staple' };

describe('a failed admin create', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a fixed message, not the driver text', async () => {
    const { createAdmin } = await loadCreateAdmin(async () => {
      throw ormError();
    });

    const result = await createAdmin(NEW_ADMIN);

    expect(result.success).toBe(false);
    expect(result.error).toBe(REFUSAL);
    expect(result.error).not.toMatch(OPERATOR_TEXT);
  });

  it('keeps the username-collision message a fixed string too', async () => {
    const { createAdmin } = await loadCreateAdmin(async () => {
      throw Object.assign(new Error('unique constraint "admins_username_key"'), { code: 'P2002' });
    });

    const result = await createAdmin(NEW_ADMIN);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Admin username already exists');
  });

  it('names the exact host grant in the server log when the role is refused', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { createAdmin } = await loadCreateAdmin(async () => {
      throw ormError();
    });

    await createAdmin(NEW_ADMIN);

    const text = logged.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(text).toContain(INSERT_GRANT);
    expect(text).toContain(SEQUENCE_GRANT);
  });

  it('never retries a refused write through the broad client', async () => {
    const { createAdmin, broadCreate } = await loadCreateAdmin(async () => {
      throw ormError();
    });

    await createAdmin(NEW_ADMIN);

    expect(broadCreate).not.toHaveBeenCalled();
  });

  it('refuses before touching the database when the role is not provisioned', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { createAdmin, securityCreate, broadCreate } = await loadCreateAdmin(
      async () => ({ id: 9 }),
      false,
    );

    const result = await createAdmin(NEW_ADMIN);

    expect(result.success).toBe(false);
    expect(result.error).toBe(REFUSAL);
    expect(result.error).not.toContain(ROLE_ENV);
    expect(securityCreate).not.toHaveBeenCalled();
    expect(broadCreate).not.toHaveBeenCalled();
    expect(logged.mock.calls.map((call) => call.join(' ')).join('\n')).toContain(ROLE_ENV);
  });
});

describe('the documented Add Admin path', () => {
  it('writes through the account-security role the deployment configures', async () => {
    const { createAdmin, securityCreate, broadCreate, audit } = await loadCreateAdmin(async () => ({
      id: 9,
    }));

    const result = await createAdmin(NEW_ADMIN);

    expect(result).toEqual({ success: true });
    expect(securityCreate).toHaveBeenCalledTimes(1);
    expect(broadCreate).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it('stores the bcrypt credential the role insert carries', async () => {
    const { createAdmin, securityCreate } = await loadCreateAdmin(async () => ({ id: 9 }));

    await createAdmin(NEW_ADMIN);

    const stored = String(securityCreate.mock.calls[0]?.[0]?.data?.authentication);
    expect(stored.startsWith('bcrypt:')).toBe(true);
    expect(stored).not.toContain(NEW_ADMIN.password);
  });
});

describe('a refused admin create is on the trail', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('files a failure row and still shows only the generic text', async () => {
    const { createAdmin, refusals } = await loadCreateAdmin(async () => {
      throw ormError();
    });

    const result = await createAdmin(NEW_ADMIN);

    expect(result).toEqual({ success: false, error: REFUSAL });
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({
      verb: 'admin:create',
      entity: 'admin',
      entityId: 'ada',
      reason: REFUSAL,
      afterValues: { username: 'ada' },
    });
  });

  it('names the collision reason on the unique branch', async () => {
    const { createAdmin, refusals } = await loadCreateAdmin(async () => {
      throw Object.assign(new Error('unique constraint "admins_username_key"'), { code: 'P2002' });
    });

    const result = await createAdmin(NEW_ADMIN);

    expect(result).toEqual({ success: false, error: 'Admin username already exists' });
    expect(refusals[0]).toMatchObject({ verb: 'admin:create', reason: 'Admin username already exists' });
  });

  it('files the missing-role refusal too, without touching a client', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { createAdmin, refusals, securityCreate, broadCreate } = await loadCreateAdmin(
      async () => ({ id: 9 }),
      false,
    );

    const result = await createAdmin(NEW_ADMIN);

    expect(result).toEqual({ success: false, error: REFUSAL });
    expect(securityCreate).not.toHaveBeenCalled();
    expect(broadCreate).not.toHaveBeenCalled();
    expect(refusals[0]).toMatchObject({ verb: 'admin:create', reason: REFUSAL });
  });
});
