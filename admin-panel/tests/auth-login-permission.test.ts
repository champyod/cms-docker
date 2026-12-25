import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';

import type { LoginActionState } from '@/app/actions/auth';

const ADMIN_ID = 7;
const USERNAME = 'ada';
const PASSWORD = 'secret';
const STORED_AUTHENTICATION = `bcrypt:${bcrypt.hashSync(PASSWORD, 10)}`;

type LoginAction = typeof import('@/app/actions/auth').login;

interface Harness {
  login: LoginAction;
  createSession: ReturnType<typeof vi.fn>;
  findCredential: ReturnType<typeof vi.fn>;
  findViaApplicationClient: ReturnType<typeof vi.fn>;
}

async function loadLoginWith(grantedPermissions: readonly string[]): Promise<Harness> {
  vi.resetModules();
  const createSession = vi.fn(async () => undefined);
  const findCredential = vi.fn(async () => ({
    id: ADMIN_ID,
    username: USERNAME,
    enabled: true,
    authentication: STORED_AUTHENTICATION,
  }));
  // The credential read uses the login client; both delegates are held so a test can prove which ran.
  const findViaApplicationClient = vi.fn(async () => null);
  vi.doMock('@/lib/auth', () => ({ createSession, deleteSession: vi.fn(), getSession: vi.fn() }));
  vi.doMock('@/lib/prisma', () => ({
    getAdminLoginClient: () => ({ admins: { findUnique: findCredential } }),
    prisma: {
      admins: {
        findUnique: findViaApplicationClient,
        update: vi.fn(async () => undefined),
      },
    },
  }));
  vi.doMock('@/lib/permissions', () => ({
    getFreshPermissions: vi.fn(async () => new Set(grantedPermissions)),
  }));
  vi.doMock('@/lib/permission-engine', () => ({
    hasEffectivePermission: (effective: ReadonlySet<string>, key: string) =>
      effective.has(key) || (effective.has('all:all') && effective.size === 1),
  }));
  vi.doMock('@/lib/captcha', () => ({
    getCaptchaEnv: () => ({ threshold: 3, banThreshold: 5 }),
    getCaptchaPublicConfig: () => ({ enabled: false, provider: 'turnstile', siteKey: '' }),
    verifyCaptcha: vi.fn(async () => true),
  }));
  vi.doMock('@/lib/auth-captcha-helpers', () => ({
    buildCaptchaRequiredState: () => ({ captchaRequired: false }),
    extractCaptchaToken: () => null,
    isCaptchaRequiredForIp: () => false,
    shouldRequireCaptcha: () => false,
  }));
  vi.doMock('@/lib/security/lockouts', () => ({ recordLoginLockout: vi.fn(async () => undefined) }));
  vi.doMock('@/lib/security/exemptions', () => ({ isLoginExempt: vi.fn(async () => false) }));
  vi.doMock('next/headers', () => ({ headers: async () => new Headers() }));
  vi.doMock('next/cache', () => ({ revalidatePath: vi.fn() }));
  vi.doMock('@/lib/redirect', () => ({
    redirect: async (path: string): Promise<never> => {
      throw Object.assign(new Error('NEXT_REDIRECT'), { redirectedTo: path });
    },
  }));
  return {
    login: (await import('@/app/actions/auth')).login,
    createSession,
    findCredential,
    findViaApplicationClient,
  };
}

function credentials(username: string = USERNAME, password: string = PASSWORD): FormData {
  const formData = new FormData();
  formData.set('username', username);
  formData.set('password', password);
  return formData;
}

async function attemptLogin(login: LoginAction): Promise<LoginActionState> {
  try {
    return await login(null, credentials());
  } catch (error) {
    // `login` ends by delegating to Next's redirect(), which signals its target by throwing.
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') return { success: true };
    throw error;
  }
}

async function loginTarget(login: LoginAction, data: FormData): Promise<string | undefined> {
  try {
    await login(null, data);
    return undefined;
  } catch (error) {
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') {
      return (error as Error & { redirectedTo?: string }).redirectedTo;
    }
    throw error;
  }
}

describe('signing in requires admin:login', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'auth-login-permission-suite-fixture-secret');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('@/lib/auth');
    vi.doUnmock('@/lib/prisma');
    vi.doUnmock('@/lib/permissions');
    vi.doUnmock('@/lib/permission-engine');
    vi.doUnmock('@/lib/captcha');
    vi.doUnmock('@/lib/auth-captcha-helpers');
    vi.doUnmock('@/lib/security/lockouts');
    vi.doUnmock('@/lib/security/exemptions');
    vi.doUnmock('next/headers');
    vi.doUnmock('next/cache');
    vi.doUnmock('@/lib/redirect');
  });

  it('opens a session for an admin whose group carries admin:login', async () => {
    const { login, createSession, findCredential, findViaApplicationClient } = await loadLoginWith([
      'admin:login',
      'ranking:read',
    ]);

    const state = await attemptLogin(login);

    expect(state.error).toBeUndefined();
    expect(createSession).toHaveBeenCalledTimes(1);
    // Four admitted columns over the login client; the application connection is never consulted.
    expect(findCredential).toHaveBeenCalledWith({
      where: { username: USERNAME },
      select: { id: true, username: true, authentication: true, enabled: true },
    });
    expect(findViaApplicationClient).not.toHaveBeenCalled();
  });

  it('refuses a ranking operator, whose group carries no admin:login', async () => {
    const { login, createSession } = await loadLoginWith(['ranking:list', 'ranking:read', 'ranking:override']);

    const state = await attemptLogin(login);

    expect(state.error).toBe('Invalid credentials');
    expect(createSession).not.toHaveBeenCalled();
  });

  it('reports the refusal exactly as a wrong password, so the account is not confirmed', async () => {
    const operator = await loadLoginWith(['ranking:read']);

    const refused = await attemptLogin(operator.login);

    expect(refused.error).toBe('Invalid credentials');
  });

  it('refuses a legacy plaintext credential instead of comparing it', async () => {
    const harness = await loadLoginWith(['admin:login']);
    harness.findCredential.mockResolvedValue({
      id: ADMIN_ID,
      username: USERNAME,
      enabled: true,
      authentication: `plaintext:${PASSWORD}`,
    });

    const state = await attemptLogin(harness.login);

    expect(state.error).toBe('Invalid credentials');
    expect(harness.createSession).not.toHaveBeenCalled();
  });

  it('returns the admin to the validated next path after signing in', async () => {
    const { login } = await loadLoginWith(['admin:login']);
    const form = credentials();
    form.set('next', '/en/contests?page=2');

    expect(await loginTarget(login, form)).toBe('/en/contests?page=2');
  });

  it('ignores a next path that leaves the panel', async () => {
    const { login } = await loadLoginWith(['admin:login']);
    const form = credentials();
    form.set('next', 'https://evil.example/phish');

    expect(await loginTarget(login, form)).toBe('/');
  });
});
