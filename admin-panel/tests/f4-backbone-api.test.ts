import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyBackbone, dryRunBackbone } from '@/lib/api/backbone';
import { loadBackboneGraph, loadWiringStudioGraph } from '@/lib/api/server/backbone';
import type { BackboneGraph } from '@/lib/api/contracts';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'backbone-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-backbone', 'x-locale': 'en' }),
}));

const GRAPH: BackboneGraph = {
  services: [
    {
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
    },
  ],
  wirings: [],
  exposures: [
    { id: 1, service_id: 1, hostname: 'contest.example.com', path: '/', tls: true, tailnet: null },
  ],
  lanes: [
    {
      id: 1,
      name: 'contest-3 default',
      default_for_contest_id: 3,
      spillover_lane_id: null,
      max_concurrency: 2,
      enabled: true,
    },
  ],
  laneWorkers: [],
  laneRules: [
    {
      id: 1,
      lane_id: 1,
      scope: 'default',
      submission_id: null,
      user_id: null,
      team_id: null,
      task_id: null,
      contest_id: null,
      priority: 1,
      enabled: true,
    },
  ],
  positions: { 'service:1': { x: 288, y: 0 } },
};

const DRY_RESULT = {
  ok: true,
  errors: [],
  warnings: ['lane contest-3 default is enabled but has no worker assigned'],
  collisions: [],
  changes: [{ area: 'position', kind: 'update', key: 'service:1', summary: 'moved service web-1' }],
  nginx: [{ path: '/etc/nginx/conf.d/cms.conf', before: 'old', after: 'new' }],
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

describe('the backbone API loader and client calls', () => {
  it('loads the backbone graph with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, graph: GRAPH }));

    expect(await loadBackboneGraph()).toEqual(GRAPH);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/backbone');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=backbone-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-backbone');
  });

  it('throws loudly when the backbone payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, graph: { ...GRAPH, positions: { 'service:1': { x: '288', y: 0 } } } }),
    );
    await expect(loadBackboneGraph()).rejects.toThrow(/did not match its contract/);
  });

  it('dry-runs the draft and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, result: DRY_RESULT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await dryRunBackbone(GRAPH)).toEqual({ success: true, result: DRY_RESULT });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backbone/dry-run');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      graph: GRAPH,
    });
    expect(await dryRunBackbone(GRAPH)).toEqual({ success: false, error: 'Forbidden' });
  });

  it('applies the draft atomically and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, graph: GRAPH }))
      .mockResolvedValueOnce(reply({ success: false, error: 'graph changed, reload' }, 409));

    expect(await applyBackbone(GRAPH)).toEqual({ success: true, graph: GRAPH });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backbone/apply');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      graph: GRAPH,
    });
    expect(await applyBackbone(GRAPH)).toEqual({ success: false, error: 'graph changed, reload' });
  });

  it('falls back to the registry endpoints when the backbone route is not served yet', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(
        reply({
          success: true,
          registry: { services: GRAPH.services, wirings: [], exposures: GRAPH.exposures },
          frontVhosts: [],
        }),
      );

    expect(await loadWiringStudioGraph()).toEqual({
      services: GRAPH.services,
      wirings: [],
      exposures: GRAPH.exposures,
      lanes: [],
      laneWorkers: [],
      laneRules: [],
      positions: {},
    });
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/services/wiring');
  });

  it('rethrows a backbone read failure that is not a missing route', async () => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Database down' }, 500));
    await expect(loadWiringStudioGraph()).rejects.toThrow(/Database down|500/);
  });
});
