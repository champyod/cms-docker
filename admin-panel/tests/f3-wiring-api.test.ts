import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadServiceRegistry } from '@/lib/api/server/wiring';
import {
  previewRegistryAction,
  removeExposureAction,
  removeServiceAction,
  removeWiringAction,
  saveExposureApplyAction,
  saveServiceAction,
  saveWiringAction,
} from '@/lib/api/wiring';
import type { ServiceInput } from '@/lib/api/contracts';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'wiring-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-wiring', 'x-locale': 'en' }),
}));

const SERVICE_RECORD = {
  id: 1,
  name: 'web-1',
  role: 'ContestWebServer',
  shard: 0,
  host: 'cms-contest-web-server',
  http_port: 25000,
  rpc_port: null,
  db_profile: 'default',
  contest_id: 3,
  enabled: true,
  image: 'cms/web',
  pull_policy: 'missing',
};

const WIRING_RECORD = {
  id: 2,
  from_service_id: 1,
  to_service_id: 2,
  relation: 'http',
  enabled: true,
};

const EXPOSURE_RECORD = {
  id: 3,
  service_id: 1,
  hostname: 'contest.example.com',
  path: '/',
  tls: true,
  tailnet: null,
};

const REGISTRY = {
  services: [SERVICE_RECORD],
  wirings: [WIRING_RECORD],
  exposures: [EXPOSURE_RECORD],
};

const SERVICE_INPUT: ServiceInput = { ...SERVICE_RECORD, role: 'ContestWebServer' };
const WIRING_INPUT = { ...WIRING_RECORD };
const EXPOSURE_INPUT = { ...EXPOSURE_RECORD };

const ARTIFACTS = [
  { mode: 'nginx', node: null, content: 'server {}' },
  { mode: 'location', node: 'edge-1', content: 'location /x {}' },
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

describe('the service wiring API loader and client calls', () => {
  it('loads the registry with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, registry: REGISTRY, frontVhosts: ['a.example.com'] }),
    );

    expect(await loadServiceRegistry()).toEqual({
      registry: REGISTRY,
      frontVhosts: ['a.example.com'],
    });
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/services/wiring');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=wiring-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-wiring');
  });

  it('throws loudly when the registry payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, registry: { ...REGISTRY, services: [{ ...SERVICE_RECORD, shard: '0' }] }, frontVhosts: [] }),
    );
    await expect(loadServiceRegistry()).rejects.toThrow(/did not match its contract/);
  });

  it('saves and removes services, wirings and exposures', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid role' }, 400))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }))

    expect(await saveServiceAction(SERVICE_INPUT)).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/services/wiring/services');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual(
      SERVICE_INPUT,
    );
    expect(await saveServiceAction(SERVICE_INPUT)).toEqual({
      success: false,
      error: 'Invalid role',
    });

    expect(await removeServiceAction(1)).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/services/wiring/services/1');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('DELETE');

    expect(await saveWiringAction(WIRING_INPUT)).toEqual({ success: true });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/services/wiring/wirings');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual(
      WIRING_INPUT,
    );

    expect(await removeWiringAction(2)).toEqual({ success: true });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/services/wiring/wirings/2');

    expect(await removeExposureAction(3)).toEqual({ success: true });
    expect(fetchStub.mock.calls[5][0]).toBe('/api/services/wiring/exposures/3');
    expect((fetchStub.mock.calls[5][1] as RequestInit).method).toBe('DELETE');
  });

  it('keeps the exposure apply outcome on a refused save and previews artifacts', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({
          success: true,
          result: { success: true, outcome: 'applied', changed: ['/x'] },
        }),
      )
      .mockResolvedValueOnce(
        reply({
          success: true,
          result: { success: false, outcome: 'refused-validation', error: 'Path must start with /' },
        }),
      )
      .mockResolvedValueOnce(reply({ success: true, artifacts: ARTIFACTS }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await saveExposureApplyAction(EXPOSURE_INPUT)).toEqual({
      success: true,
      outcome: 'applied',
      changed: ['/x'],
    });
    expect(await saveExposureApplyAction(EXPOSURE_INPUT)).toEqual({
      success: false,
      outcome: 'refused-validation',
      error: 'Path must start with /',
    });

    expect(await previewRegistryAction()).toEqual({ success: true, artifacts: ARTIFACTS });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/services/wiring/preview');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(await previewRegistryAction()).toEqual({ success: false, error: 'Forbidden' });
  });
});
