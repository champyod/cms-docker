import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  controlContainer,
  fetchContainerLogs,
  getContainerConfig,
  getContainerContestId,
  getContainerLogs,
  resetRestartCount,
  runCompose,
  syncContainerConfigWithDocker,
  updateContainerConfig,
} from '@/lib/api/containers';

const CONFIG = {
  'cms-db': {
    autoRestart: true,
    maxRestarts: 5,
    currentRestarts: 1,
    lastRestartTime: 1756720800000,
    discordNotifications: true,
  },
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

describe('the containers client endpoints', () => {
  it('controls a container and runs compose, mapping refusals', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Protected container' }, 403))
      .mockResolvedValueOnce(reply({ success: true, output: 'compose up done' }))
      .mockResolvedValueOnce(reply({ success: true, output: 'compose down done' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Host compose location unknown' }, 500));

    expect(await controlContainer('cms-db', 'restart')).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/containers/control');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      id: 'cms-db',
      action: 'restart',
    });
    expect(await controlContainer('cms-waf', 'stop')).toEqual({
      success: false,
      error: 'Protected container',
    });

    expect(await runCompose('up', 'core')).toEqual({
      success: true,
      output: 'compose up done',
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/containers/compose');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      action: 'up',
      serviceType: 'core',
    });
    expect(await runCompose('down')).toEqual({ success: true, output: 'compose down done' });
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      action: 'down',
    });
    expect(await runCompose('build', 'worker')).toEqual({
      success: false,
      error: 'Host compose location unknown',
    });
  });

  it('reads polled and recorded logs with the tail query', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, logs: 'line 1' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid container id or action' }, 400))
      .mockResolvedValueOnce(reply({ success: true, logs: 'line 2' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'docker logs failed' }, 500));

    expect(await fetchContainerLogs('cms-db', 50)).toEqual({ success: true, logs: 'line 1' });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/containers/logs?id=cms-db&tail=50');
    expect(await fetchContainerLogs('bad id')).toEqual({
      success: false,
      error: 'Invalid container id or action',
    });
    expect(await getContainerLogs('cms-db')).toEqual({ success: true, logs: 'line 2' });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/containers/logs/recorded?id=cms-db&tail=100');
    expect(await getContainerLogs('cms-db', 10)).toEqual({
      success: false,
      error: 'docker logs failed',
    });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/containers/logs/recorded?id=cms-db&tail=10');
  });

  it('reads and updates the restart config', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, config: CONFIG }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid restart policy' }, 400))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }));

    expect(await getContainerConfig()).toEqual(CONFIG);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/containers/config');
    await expect(getContainerConfig()).rejects.toThrow('Forbidden');

    expect(
      await updateContainerConfig('cms-db', { autoRestart: true, maxRestarts: 3 }),
    ).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/containers/config');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      containerId: 'cms-db',
      config: { autoRestart: true, maxRestarts: 3 },
    });
    expect(await updateContainerConfig('cms-waf', { autoRestart: false })).toEqual({
      success: false,
      error: 'Invalid restart policy',
    });

    expect(await resetRestartCount('cms-db')).toEqual({ success: true });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/containers/config/reset-restarts');
    expect(JSON.parse(String((fetchStub.mock.calls[4][1] as RequestInit).body))).toEqual({
      containerId: 'cms-db',
    });
    expect(await syncContainerConfigWithDocker('cms-db')).toEqual({ success: true });
    expect(fetchStub.mock.calls[5][0]).toBe('/api/containers/config/sync');
    expect(JSON.parse(String((fetchStub.mock.calls[5][1] as RequestInit).body))).toEqual({
      containerId: 'cms-db',
    });
  });

  it('reads the contest id from the contest web server container', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, contestId: 3 }))
      .mockResolvedValueOnce(reply({ success: true, contestId: null }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getContainerContestId()).toEqual({ success: true, contestId: 3 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/containers/contest-id');
    expect(await getContainerContestId()).toEqual({ success: true, contestId: null });
    expect(await getContainerContestId()).toEqual({ success: false, error: 'Forbidden' });
  });
});
