import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { moveEvaluationLane } from '@/lib/api/evaluation';
import { loadEvaluationLaneBoard } from '@/lib/api/server/evaluation';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'lanes-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-lanes', 'x-locale': 'en' }),
}));

const BOARD = {
  lanes: [
    {
      lane: 'final',
      items: [
        {
          submissionId: 19,
          lane: 'final',
          username: 'ada',
          taskName: 'sum',
          timestamp: '2026-09-01T10:00:00.000Z',
          waitingCount: 2,
          assignedBy: 1,
          reason: 'Manual move',
        },
      ],
    },
  ],
  waitingSource: 'rpc',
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

describe('the evaluation lanes API loader and move call', () => {
  it('loads the lane board with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...BOARD }));

    expect(await loadEvaluationLaneBoard()).toEqual(BOARD);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/evaluation/lanes');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=lanes-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-lanes');
  });

  it('throws loudly when the lane board payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, lanes: [], waitingSource: 'cache' }),
    );
    await expect(loadEvaluationLaneBoard()).rejects.toThrow(/did not match its contract/);
  });

  it('moves a submission between lanes and keeps the rejected field marker', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(
        reply({ success: false, error: 'Reason must not be empty', field: 'reason' }, 400),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Submission not found' }, 404));

    expect(await moveEvaluationLane(19, 'final', 'Manual move')).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/evaluation/lanes/move');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      submissionId: 19,
      lane: 'final',
      reason: 'Manual move',
    });

    expect(await moveEvaluationLane(19, 'final', '')).toEqual({
      success: false,
      error: 'Reason must not be empty',
      field: 'reason',
    });
    expect(await moveEvaluationLane(19, 'final', 'x')).toEqual({
      success: false,
      error: 'Submission not found',
      field: undefined,
    });
  });
});
