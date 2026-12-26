import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assignLaneWorker,
  assignSubmissionToLane,
  createLaneRule,
  deleteLaneRule,
  getLanesBoard,
  updateLane,
} from '@/lib/api/lanes';
import { loadLanesBoard } from '@/lib/api/server/lanesBoard';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'lanes-board-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-lanes-board', 'x-locale': 'en' }),
}));

const BOARD = {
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
  laneWorkers: [{ lane_id: 1, worker_service_id: 10 }],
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
  workerServices: [
    {
      id: 10,
      name: 'worker-0',
      role: 'Worker',
      shard: 0,
      host: 'cms-worker-0',
      http_port: 26000,
      rpc_port: null,
      db_profile: 'default',
      contest_id: null,
      enabled: true,
      image: 'cms/worker',
      pull_policy: 'missing',
    },
  ],
  queue: [
    {
      submissionId: 101,
      username: 'ada',
      taskName: 'sum',
      contestId: 3,
      submittedAt: '2026-09-01T10:00:00.000Z',
      laneId: null,
    },
  ],
};

const RULE = {
  id: 2,
  lane_id: 1,
  scope: 'user_contest',
  submission_id: null,
  user_id: 5,
  team_id: null,
  task_id: null,
  contest_id: 3,
  priority: 1,
  enabled: true,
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

describe('the lanes board API loader and client calls', () => {
  it('loads the board with the forwarded cookie and throws on a broken payload', async () => {
    fetchStub.mockResolvedValueOnce(reply({ success: true, board: BOARD }));
    expect(await getLanesBoard()).toEqual(BOARD);
    const [url] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/lanes/board');

    fetchStub.mockResolvedValueOnce(
      reply({ success: true, board: { ...BOARD, queue: [{ ...BOARD.queue[0], laneId: 'x' }] } }),
    );
    await expect(getLanesBoard()).rejects.toThrow(/did not match its contract/);
  });

  it('creates and deletes rules and updates lanes with the expected methods and bodies', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, rule: RULE }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Selectors required' }, 400))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true, lane: { ...BOARD.lanes[0], spillover_lane_id: null } }));

    expect(await createLaneRule(1, { scope: 'user_contest', user_id: 5, contest_id: 3 })).toEqual(RULE);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/lanes/1/rules');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      scope: 'user_contest',
      user_id: 5,
      contest_id: 3,
    });
    await expect(createLaneRule(1, { scope: 'user_contest' })).rejects.toThrow('Selectors required');

    await deleteLaneRule(2);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/lanes/rules/2');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('DELETE');

    expect(await updateLane(1, { max_concurrency: 4 })).toEqual({
      ...BOARD.lanes[0],
      spillover_lane_id: null,
    });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/lanes/1');
    expect((fetchStub.mock.calls[3][1] as RequestInit).method).toBe('PATCH');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      max_concurrency: 4,
    });
  });

  it('assigns lane workers and submissions', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Lane not found' }, 404));

    await assignLaneWorker(1, 10, true);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/lanes/1/workers');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      workerServiceId: 10,
      assigned: true,
    });
    await expect(assignLaneWorker(1, 10, false)).rejects.toThrow('Forbidden');

    await assignSubmissionToLane(101, 1);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/lanes/assignments/101');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({ laneId: 1 });
    await expect(assignSubmissionToLane(101, null)).rejects.toThrow('Lane not found');
  });

  it('loads the SSR board and falls back to the legacy lanes board when the new route is missing', async () => {
    fetchStub.mockResolvedValueOnce(reply({ success: true, board: BOARD }));
    expect(await loadLanesBoard()).toEqual(BOARD);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/lanes/board');

    fetchStub
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(
        reply({
          success: true,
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
        }),
      );
    expect(await loadLanesBoard()).toEqual({
      lanes: [
        {
          id: 1,
          name: 'final',
          default_for_contest_id: null,
          spillover_lane_id: null,
          max_concurrency: null,
          enabled: true,
        },
      ],
      laneWorkers: [],
      laneRules: [],
      workerServices: [],
      queue: [
        {
          submissionId: 19,
          username: 'ada',
          taskName: 'sum',
          contestId: 0,
          submittedAt: '2026-09-01T10:00:00.000Z',
          laneId: 1,
        },
      ],
    });
  });
});
