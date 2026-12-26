import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addMonitorTarget,
  removeMonitorTarget,
  testMonitorTarget,
  toggleMonitorTarget,
} from '@/lib/api/monitor';
import {
  getDiscordNotificationSettings,
  saveDiscordNotificationSettings,
  sendTestDiscordAlert,
} from '@/lib/api/notifications';
import { loadMonitorTargets } from '@/lib/api/server/monitor';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'monitor-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-monitor', 'x-locale': 'en' }),
}));

const TARGET = {
  id: 't1',
  url: 'https://example.test/health',
  interval: 60,
  timeout: 5,
  expectedStatus: 200,
  alertDiscord: true,
  enabled: true,
  createdAt: '2026-09-01T10:00:00.000Z',
  updatedAt: '2026-09-01T10:00:00.000Z',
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

describe('the monitor target API loader and client calls', () => {
  it('loads the monitor targets with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, targets: [TARGET] }));

    expect(await loadMonitorTargets()).toEqual([TARGET]);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/monitor/targets');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=monitor-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-monitor');
  });

  it('throws loudly when the monitor targets payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, targets: [{ ...TARGET, interval: '60' }] }),
    );
    await expect(loadMonitorTargets()).rejects.toThrow(/did not match its contract/);
  });

  it('adds, toggles, tests and removes monitor targets', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, target: TARGET }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Insufficient field permissions' }, 403))
      .mockResolvedValueOnce(reply({ success: true, target: { ...TARGET, enabled: false } }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Target not found' }, 404))
      .mockResolvedValueOnce(
        reply({ success: true, result: { status: 200, expectedStatus: 200, matched: true, latency: 42 } }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'fetch failed' }, 502))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Target not found' }, 404));

    expect(
      await addMonitorTarget({
        url: 'https://example.test/health',
        interval: 60,
        timeout: 5,
        expectedStatus: 200,
      }),
    ).toEqual({ success: true, data: TARGET });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/monitor/targets');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      url: 'https://example.test/health',
      interval: 60,
      timeout: 5,
      expectedStatus: 200,
    });
    expect(await addMonitorTarget({ url: 'https://example.test/health' })).toEqual({
      success: false,
      error: 'Insufficient field permissions',
    });

    expect(await toggleMonitorTarget('t1')).toEqual({
      success: true,
      data: { ...TARGET, enabled: false },
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/monitor/targets/t1/toggle');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(await toggleMonitorTarget('t1')).toEqual({ success: false, error: 'Target not found' });

    expect(await testMonitorTarget('t1')).toEqual({
      success: true,
      data: { status: 200, expectedStatus: 200, matched: true, latency: 42 },
    });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/monitor/targets/t1/test');
    expect(await testMonitorTarget('t1')).toEqual({ success: false, error: 'fetch failed' });

    expect(await removeMonitorTarget('t1')).toEqual({ success: true });
    expect(fetchStub.mock.calls[6][0]).toBe('/api/monitor/targets/t1');
    expect((fetchStub.mock.calls[6][1] as RequestInit).method).toBe('DELETE');
    expect(await removeMonitorTarget('t1')).toEqual({ success: false, error: 'Target not found' });
  });
});

describe('the Discord notification client calls', () => {
  it('reads and saves the Discord settings with the locale', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({
          success: true,
          configTomlPresent: true,
          configWebhookUrl: 'https://discord.test/wh',
        }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Webhook URL must be https' }, 400));

    expect(await getDiscordNotificationSettings()).toEqual({
      success: true,
      configTomlPresent: true,
      configWebhookUrl: 'https://discord.test/wh',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/notifications/settings');
    expect(await getDiscordNotificationSettings()).toEqual({
      success: false,
      error: 'Forbidden',
    });

    expect(
      await saveDiscordNotificationSettings(
        { webhookUrl: 'https://discord.test/wh', roleId: '123' },
        'th',
      ),
    ).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/notifications/settings');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      webhookUrl: 'https://discord.test/wh',
      roleId: '123',
      locale: 'th',
    });
    expect(
      await saveDiscordNotificationSettings({ webhookUrl: 'http://x', roleId: '' }, 'en'),
    ).toEqual({ success: false, error: 'Webhook URL must be https' });
  });

  it('sends a test alert and keeps the delivery status on failure', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, status: 204 }))
      .mockResolvedValueOnce(
        reply({ success: false, error: 'Discord answered 500', status: 500 }, 502),
      )
      .mockResolvedValueOnce(reply({ success: true, status: 204 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'No webhook configured' }, 400));

    expect(
      await sendTestDiscordAlert(
        { webhookUrl: 'https://discord.test/wh', roleId: '123' },
        'en',
      ),
    ).toEqual({ success: true, status: 204 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/notifications/test');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      webhookUrl: 'https://discord.test/wh',
      roleId: '123',
      locale: 'en',
    });
    expect(
      await sendTestDiscordAlert(
        { webhookUrl: 'https://discord.test/wh', roleId: '123' },
        'en',
      ),
    ).toEqual({ success: false, error: 'Discord answered 500', status: 500 });

    expect(await sendTestDiscordAlert(undefined, 'en')).toEqual({ success: true, status: 204 });
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      locale: 'en',
    });
    expect(await sendTestDiscordAlert(undefined, 'en')).toEqual({
      success: false,
      error: 'No webhook configured',
      status: 0,
    });
  });
});
