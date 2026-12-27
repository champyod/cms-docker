import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ callApi: vi.fn() }));

vi.mock('@/lib/api/endpoint', () => ({
  callApi: mocks.callApi,
  firstIssueMessage: (error: { issues: ReadonlyArray<{ message: string }> }): string =>
    error.issues[0]?.message ?? 'Invalid request',
}));

import { applyBackbone } from '@/lib/api/backbone';
import { assignSubmissionToLane } from '@/lib/api/lanes';

const EMPTY_GRAPH = {
  services: [],
  wirings: [],
  exposures: [],
  lanes: [],
  laneWorkers: [],
  laneRules: [],
  positions: {},
};

afterEach(() => {
  mocks.callApi.mockReset();
});

describe('session-expiry code preservation', () => {
  it('applyBackbone carries the structured session_expired code to the studio', async () => {
    mocks.callApi.mockResolvedValue({ ok: false, error: 'Request refused', code: 'session_expired', status: 401 });
    await expect(applyBackbone(EMPTY_GRAPH)).resolves.toEqual({
      success: false,
      error: 'Request refused',
      code: 'session_expired',
    });
  });

  it('assignSubmissionToLane rejects with an error carrying session_expired', async () => {
    mocks.callApi.mockResolvedValue({ ok: false, error: 'Request refused', code: 'session_expired', status: 401 });
    await expect(assignSubmissionToLane(101, 1)).rejects.toMatchObject({
      message: 'Request refused',
      code: 'session_expired',
    });
  });
});
