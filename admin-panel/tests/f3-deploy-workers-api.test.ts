import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deployContest,
  fetchActiveDeployOperation,
  getActiveDeployOperation,
  settleDeployOperations,
} from '@/lib/api/deploy';
import { getWorkers, getWorkersLiveStatus, updateWorkers } from '@/lib/api/workers';

const OPERATION = {
  operationId: 'op-1',
  contestId: 3,
  startedAt: '2026-09-01T10:00:00.000Z',
  percent: 42.5,
};

const NODE = {
  id: 'w0',
  host: '127.0.0.1',
  port: 26000,
  shard: 0,
  endpoint: '127.0.0.1:26000',
  connection: 'connected',
  state: 'running',
  health: 'ok',
  activity: 'idle',
  reachable: true,
  tasks: 2,
  load: 0.5,
  lagging: false,
  contest: 3,
  uptime: '2h',
  restarts: 0,
  lastLog: 'ready',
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

describe('the contest deploy client endpoints', () => {
  it('starts a deploy and keeps the already-running refusal marker', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, operationId: 'op-1' }))
      .mockResolvedValueOnce(
        reply({ success: false, error: 'A deploy is already in progress.', alreadyRunning: true }, 409),
      );

    expect(await deployContest(3)).toEqual({
      success: true,
      operationId: 'op-1',
      error: undefined,
      alreadyRunning: undefined,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/deploy/contest');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      contestId: 3,
    });
    expect(await deployContest(3)).toEqual({
      success: false,
      error: 'A deploy is already in progress.',
      alreadyRunning: true,
    });
  });

  it('reads the active operation on the unaudited and recorded paths', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, operation: OPERATION }))
      .mockResolvedValueOnce(reply({ success: true, operation: null }))
      .mockResolvedValueOnce(reply({ success: true, operation: OPERATION }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await fetchActiveDeployOperation()).toEqual(OPERATION);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/deploy/operations/active');
    expect(await fetchActiveDeployOperation()).toBeNull();

    expect(await getActiveDeployOperation()).toEqual(OPERATION);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/deploy/operations/active/recorded');
    await expect(getActiveDeployOperation()).rejects.toThrow('Forbidden');
  });

  it('settles deploy operations and rejects a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    await expect(settleDeployOperations()).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[0][0]).toBe('/api/deploy/operations/settle');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    await expect(settleDeployOperations()).rejects.toThrow('Forbidden');
  });
});

describe('the worker client endpoints', () => {
  it('reads and updates the worker config', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, workers: [{ host: '127.0.0.1', port: 26000 }], error: null }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(
        reply({ success: false, error: 'Invalid hostnames or ports: bad:0' }, 400),
      );

    expect(await getWorkers()).toEqual({
      workers: [{ host: '127.0.0.1', port: 26000 }],
      error: null,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/workers/config');
    expect(await getWorkers()).toEqual({ workers: [], error: 'Forbidden' });

    expect(await updateWorkers([{ host: '127.0.0.1', port: 26000 }])).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/workers/config');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      workers: [{ host: '127.0.0.1', port: 26000 }],
    });
    expect(await updateWorkers([{ host: 'bad', port: 0 }])).toEqual({
      success: false,
      error: 'Invalid hostnames or ports: bad:0',
    });
  });

  it('reads the live worker status and maps a refusal to the forbidden state', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({
          success: true,
          forbidden: false,
          canManage: true,
          workers: [NODE],
          error: null,
        }),
      )
      .mockResolvedValueOnce(reply({ success: true, forbidden: true, canManage: false, workers: [], error: null }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getWorkersLiveStatus()).toEqual({
      forbidden: false,
      canManage: true,
      workers: [NODE],
      error: null,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/workers/live');
    expect(await getWorkersLiveStatus()).toEqual({
      forbidden: true,
      canManage: false,
      workers: [],
      error: null,
    });
    expect(await getWorkersLiveStatus()).toEqual({
      forbidden: true,
      canManage: false,
      workers: [],
      error: null,
    });
  });
});
