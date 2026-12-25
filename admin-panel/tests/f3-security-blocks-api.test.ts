import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadSecurityBlocks } from '@/lib/api/server/security';
import {
  clearLoginActivity,
  grantLoginExemption,
  queueUnban,
  readCounterAttempts,
  revokeLoginExemption,
  unlockLoginLockout,
} from '@/lib/api/security';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'security-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-security', 'x-locale': 'en' }),
}));

const BANNED = {
  bans: [{ jail: 'sshd', ip: '203.0.113.5', bannedAt: null, expiresAt: null }],
  jailNames: ['sshd'],
  agentStateUpdatedAt: null,
  agentReported: true,
};

const LOCKOUT = {
  id: '1',
  kind: 'login_lockout',
  source: 'app',
  ip: '203.0.113.5',
  subject: 'ada',
  detail: {},
  startedAt: '2026-09-01T10:00:00.000Z',
  expiresAt: '2026-09-01T11:00:00.000Z',
  active: true,
};

const EXEMPTION = { ...LOCKOUT, id: '2', kind: 'login_exemption', expiresAt: null };

const ACTIVITY = {
  ok: true,
  rows: [
    {
      key: 'k1',
      surface: 'admin',
      subject: 'ada @ 203.0.113.5',
      username: 'ada',
      ip: '203.0.113.5',
      failures: 3,
      windowSeconds: 420,
      lastFailedAt: '2026-09-01T10:00:00.000Z',
      lastSuccessAt: null,
    },
  ],
};

const CAPTCHA = {
  enabled: false,
  threshold: 5,
  banThreshold: 10,
  counterStoreReachable: true,
  providers: [],
};

const PAYLOAD = {
  banned: BANNED,
  lockouts: [LOCKOUT],
  exemptions: [EXEMPTION],
  activity: ACTIVITY,
  captcha: CAPTCHA,
  labels: { admin: 'Admin' },
};

const ATTEMPT = {
  at: 1756720800000,
  ip: '203.0.113.5',
  surfaceKey: 'admin',
  path: '/api/auth/login',
  ua: null,
};

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('the security blocks API loader and client calls', () => {
  it('loads the blocks payload with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...PAYLOAD }));

    expect(await loadSecurityBlocks()).toEqual(PAYLOAD);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/security/blocks');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=security-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-security');
  });

  it('throws loudly when the blocks payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, ...PAYLOAD, lockouts: [{ ...LOCKOUT, kind: 'captcha' }] }),
    );
    await expect(loadSecurityBlocks()).rejects.toThrow(/did not match its contract/);
  });

  it('queues an unban, unlocks a lockout and clears an activity counter', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Unban queued' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required to unban an address' }, 400))
      .mockResolvedValueOnce(reply({ success: true, message: 'Lockout lifted for ada' }))
      .mockResolvedValueOnce(reply({ success: true }));

    expect(await queueUnban('sshd', '203.0.113.5', 'duplicate')).toEqual({
      success: true,
      message: 'Unban queued',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/blocks/unban');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      jail: 'sshd',
      ip: '203.0.113.5',
      reason: 'duplicate',
    });
    expect(await queueUnban('sshd', '203.0.113.5', '')).toEqual({
      success: false,
      error: 'A reason is required to unban an address',
    });

    expect(await unlockLoginLockout('ada', 'local', 'manual')).toEqual({
      success: true,
      message: 'Lockout lifted for ada',
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/security/blocks/unlock');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      username: 'ada',
      ip: 'local',
      reason: 'manual',
    });

    expect(await clearLoginActivity('k1', 'manual')).toEqual({ success: true });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/security/blocks/activity/clear');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      key: 'k1',
      reason: 'manual',
    });
  });

  it('reads the attempts behind a counter and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, attempts: [ATTEMPT] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'REDIS_URL is not configured' }, 503));

    expect(await readCounterAttempts('k1')).toEqual({ ok: true, attempts: [ATTEMPT] });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/blocks/activity/attempts?key=k1');
    expect(await readCounterAttempts('k1')).toEqual({
      ok: false,
      error: 'REDIS_URL is not configured',
    });
  });

  it('grants and revokes login exemptions', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Exemption recorded' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required to exempt an account or address' }, 400))
      .mockResolvedValueOnce(reply({ success: true, message: 'Exemption revoked.' }));

    expect(await grantLoginExemption('account', 'ada', '203.0.113.5', 'trusted')).toEqual({
      success: true,
      message: 'Exemption recorded',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/exemptions');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      scope: 'account',
      username: 'ada',
      ip: '203.0.113.5',
      reason: 'trusted',
    });
    expect(await grantLoginExemption('account', 'ada', '203.0.113.5', '')).toEqual({
      success: false,
      error: 'A reason is required to exempt an account or address',
    });

    expect(await revokeLoginExemption('ada', '203.0.113.5', 'done')).toEqual({
      success: true,
      message: 'Exemption revoked.',
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/security/exemptions/revoke');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      subject: 'ada',
      ip: '203.0.113.5',
      reason: 'done',
    });
  });
});
