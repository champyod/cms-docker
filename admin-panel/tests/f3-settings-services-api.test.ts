import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readActiveContestId,
  readConfigTomlValues,
  readDatabaseProfiles,
  updateConfigTomlValues,
} from '@/lib/api/configToml';
import {
  analyzeContainerDependencies,
  analyzeRestartRequirements,
  getDeploymentMode,
  pullLatestImages,
  rebuildImages,
  restartServices,
  updateServer,
} from '@/lib/api/services';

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

describe('the config.toml client endpoints', () => {
  it('reads and writes config values and maps refusals', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, values: { ACTIVE_DATABASE: 'default', WAF_ENABLED: 'true' } }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not a config.toml section: nope' }, 400));

    expect(
      await readConfigTomlValues([
        { section: 'core', key: 'ACTIVE_DATABASE' },
        { section: 'infra', key: 'WAF_ENABLED' },
      ]),
    ).toEqual({ success: true, values: { ACTIVE_DATABASE: 'default', WAF_ENABLED: 'true' } });
    expect(fetchStub.mock.calls[0][0]).toBe(
      '/api/config/values?keys=core.ACTIVE_DATABASE%2Cinfra.WAF_ENABLED',
    );
    expect(await readConfigTomlValues([{ section: 'core', key: 'ACTIVE_DATABASE' }])).toEqual({
      success: false,
      error: 'Forbidden',
    });

    expect(
      await updateConfigTomlValues([{ section: 'infra', key: 'WAF_ENABLED', value: 'true' }]),
    ).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/config/values');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      updates: [{ section: 'infra', key: 'WAF_ENABLED', value: 'true' }],
    });
    expect(
      await updateConfigTomlValues([{ section: 'nope', key: 'X', value: '1' }]),
    ).toEqual({ success: false, error: 'Not a config.toml section: nope' });
  });

  it('reads database profiles and the active contest', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, profiles: ['default', 'archive'] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, contestId: 3 }))
      .mockResolvedValueOnce(reply({ success: true, contestId: null }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Read failed' }, 500));

    expect(await readDatabaseProfiles()).toEqual({
      success: true,
      profiles: ['default', 'archive'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/config/database-profiles');
    expect(await readDatabaseProfiles()).toEqual({ success: false, error: 'Forbidden' });

    expect(await readActiveContestId()).toEqual({ success: true, contestId: 3 });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/config/active-contest');
    expect(await readActiveContestId()).toEqual({ success: true, contestId: null });
    expect(await readActiveContestId()).toEqual({ success: false, error: 'Read failed' });
  });
});

describe('the service control client endpoints', () => {
  it('reads the deployment mode, restart requirements and container dependencies', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, mode: 'img', resolved: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, requiredRestarts: ['proxy', 'admin'] }))
      .mockResolvedValueOnce(
        reply({ success: true, containers: ['cms-monitor', 'cms-proxy', 'database'] }),
      );

    expect(await getDeploymentMode()).toEqual({ mode: 'img', resolved: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/deploy/mode');
    await expect(getDeploymentMode()).rejects.toThrow('Forbidden');

    expect(await analyzeRestartRequirements(['WAF_ENABLED', 'CONTEST_ID'])).toEqual({
      requiredRestarts: ['proxy', 'admin'],
    });
    expect(fetchStub.mock.calls[2][0]).toBe(
      '/api/services/restart-requirements?keys=WAF_ENABLED%2CCONTEST_ID',
    );
    expect(await analyzeContainerDependencies(['cms-monitor', 'cms-proxy'])).toEqual([
      'cms-monitor',
      'cms-proxy',
      'database',
    ]);
    expect(fetchStub.mock.calls[3][0]).toBe(
      '/api/services/dependencies?containers=cms-monitor%2Ccms-proxy',
    );
  });

  it('restarts services and starts a server update', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, message: 'Services (custom) restarted.', output: 'stdout' }),
      )
      .mockResolvedValueOnce(reply({ success: true, message: 'Services (all) restarted.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required' }, 400))
      .mockResolvedValueOnce(reply({ success: true, message: 'Server update started in background.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await restartServices('custom', ['monitor'], 'reason')).toEqual({
      success: true,
      message: 'Services (custom) restarted.',
      output: 'stdout',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/services/restart');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      type: 'custom',
      customList: ['monitor'],
      reason: 'reason',
    });

    expect(await restartServices('all', undefined, 'reason')).toEqual({
      success: true,
      message: 'Services (all) restarted.',
      output: undefined,
    });
    expect(JSON.parse(String((fetchStub.mock.calls[1][1] as RequestInit).body))).toEqual({
      type: 'all',
      reason: 'reason',
    });
    expect(await restartServices('all', undefined, '')).toEqual({
      success: false,
      error: 'A reason is required',
    });

    expect(await updateServer()).toEqual({
      success: true,
      message: 'Server update started in background.',
    });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/services/update-server');
    expect((fetchStub.mock.calls[3][1] as RequestInit).method).toBe('POST');
    expect(await updateServer()).toEqual({ success: false, error: 'Forbidden' });
  });

  it('pulls images and rebuilds a stack', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Images pulled successfully', output: 'pull log' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'pull failed' }, 500))
      .mockResolvedValueOnce(reply({ success: true, message: 'admin stack rebuilt successfully', output: 'build log' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'build failed' }, 500));

    expect(await pullLatestImages()).toEqual({
      success: true,
      message: 'Images pulled successfully',
      output: 'pull log',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/docker/images/pull');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(await pullLatestImages()).toEqual({ success: false, error: 'pull failed' });

    expect(await rebuildImages('admin')).toEqual({
      success: true,
      message: 'admin stack rebuilt successfully',
      output: 'build log',
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/docker/images/rebuild');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      stack: 'admin',
    });
    expect(await rebuildImages('admin')).toEqual({ success: false, error: 'build failed' });
  });
});
