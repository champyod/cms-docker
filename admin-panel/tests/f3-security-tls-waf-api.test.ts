import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadTlsState, loadWafState } from '@/lib/api/server/security';
import {
  applyWafSettings,
  requestCertificateRenewal,
  restartWaf,
  saveWafSettings,
} from '@/lib/api/security';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'tls-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-tls', 'x-locale': 'en' }),
}));

const TLS_STATE = {
  lineages: [
    {
      lineage: 'example',
      subject: 'CN=example',
      validFrom: '2026-01-01T00:00:00.000Z',
      validTo: '2026-04-01T00:00:00.000Z',
      daysRemaining: 20,
      expiresSoon: true,
    },
  ],
  unreadableLineages: ['old'],
  proxyStatus: 'running',
  certbotStatus: null,
};

const WAF_STATE = {
  settings: {
    enabled: true,
    ruleEngine: 'DetectionOnly',
    responseBodyAccess: 'Off',
    paranoia: 1,
    anomalyInbound: 5,
    anomalyOutbound: 4,
  },
  crs: { paranoia: 1, anomalyInbound: 5, anomalyOutbound: 4 },
  containerStatus: 'running',
  alerts: [
    {
      id: 'a1',
      timestamp: '2026-09-01T10:00:00.000Z',
      clientIp: '203.0.113.5',
      uri: '/x',
      ruleIds: ['920100'],
      anomalyScore: 10,
      blocked: false,
      messages: ['msg'],
    },
  ],
  skippedAlertLines: 2,
};

const WAF_INPUT = {
  enabled: '1',
  ruleEngine: 'DetectionOnly',
  responseBodyAccess: 'Off',
  paranoia: '2',
  anomalyInbound: '5',
  anomalyOutbound: '4',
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

describe('the TLS and WAF API loaders and client calls', () => {
  it('loads the TLS and WAF state with the forwarded cookie', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...TLS_STATE }))
      .mockResolvedValueOnce(reply({ success: true, ...WAF_STATE }));

    expect(await loadTlsState()).toEqual(TLS_STATE);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/security/tls');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=tls-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-tls');

    expect(await loadWafState()).toEqual(WAF_STATE);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/security/waf');
  });

  it('throws loudly when a TLS or WAF payload breaks the contract', async () => {
    fetchStub.mockResolvedValueOnce(
      reply({ success: true, ...TLS_STATE, lineages: [{ ...TLS_STATE.lineages[0], daysRemaining: '20' }] }),
    );
    await expect(loadTlsState()).rejects.toThrow(/did not match its contract/);

    fetchStub.mockResolvedValueOnce(
      reply({ success: true, ...WAF_STATE, settings: { ...WAF_STATE.settings, ruleEngine: 'Maybe' } }),
    );
    await expect(loadWafState()).rejects.toThrow(/did not match its contract/);
  });

  it('requests a certificate renewal and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Renewal queued' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required to renew certificates' }, 400));

    expect(await requestCertificateRenewal('expiring')).toEqual({
      success: true,
      message: 'Renewal queued',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/tls/renew');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      reason: 'expiring',
    });
    expect(await requestCertificateRenewal('')).toEqual({
      success: false,
      error: 'A reason is required to renew certificates',
    });
  });

  it('saves, applies and restarts the WAF with the expected bodies', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required to change WAF settings' }, 400))
      .mockResolvedValueOnce(reply({ success: true, output: 'recreated' }))
      .mockResolvedValueOnce(reply({ success: true }));

    expect(await saveWafSettings(WAF_INPUT, 'tighten')).toEqual({ success: true, output: undefined });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/waf/save');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      settings: WAF_INPUT,
      reason: 'tighten',
    });
    expect(await saveWafSettings(WAF_INPUT, '')).toEqual({
      success: false,
      error: 'A reason is required to change WAF settings',
    });

    expect(await applyWafSettings('sync')).toEqual({ success: true, output: 'recreated' });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/security/waf/apply');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      reason: 'sync',
    });

    expect(await restartWaf('restart')).toEqual({ success: true, output: undefined });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/security/waf/restart');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      reason: 'restart',
    });
  });
});
