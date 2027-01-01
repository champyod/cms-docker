import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadDashboard } from '@/lib/api/server/dashboard';
import { loadServiceStatus } from '@/lib/api/server/services';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'dashboard-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-dashboard', 'x-locale': 'en' }),
}));

const STATS = {
  usersCount: 10,
  contestsCount: 4,
  activeContestsCount: 1,
  submissionsCount: 120,
  pendingSubmissions: 2,
  activeContesters: 7,
};

const ACTIVITY = [
  { id: 19, timestamp: '2026-09-01T10:00:00.000Z', username: 'ada', taskName: 'sum' },
];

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

describe('the dashboard and service status loaders', () => {
  it('loads the dashboard stats and recent activity with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, stats: STATS, recentActivity: ACTIVITY }));

    expect(await loadDashboard()).toEqual({ stats: STATS, recentActivity: ACTIVITY });
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/stats');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=dashboard-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-dashboard');
  });

  it('loads the service status summary', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, status: 'degraded', running: 2, total: 3 }));

    expect(await loadServiceStatus()).toEqual({ status: 'degraded', running: 2, total: 3, services: [] });
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/services/status');
  });

  it('throws loudly when a dashboard or service payload breaks the contract', async () => {
    fetchStub.mockResolvedValueOnce(
      reply({ success: true, stats: { ...STATS, usersCount: '10' }, recentActivity: [] }),
    );
    await expect(loadDashboard()).rejects.toThrow(/did not match its contract/);

    fetchStub.mockResolvedValueOnce(reply({ success: true, status: 'online', running: 2, total: 3 }));
    await expect(loadServiceStatus()).rejects.toThrow(/did not match its contract/);
  });
});
