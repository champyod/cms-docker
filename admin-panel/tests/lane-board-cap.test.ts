import { describe, expect, it, vi, beforeEach } from 'vitest';

interface SubmissionRow {
  id: number;
  lane_id: number | null;
  timestamp: Date;
  tasks: { name: string };
  participations: { user_id: number; users: { username: string } };
}

interface LaneRow {
  id: number;
  name: string;
  worker_id: number | null;
  evaluation_workers: { id: number; name: string } | null;
}

const stubs = {
  lanes: [] as LaneRow[],
  workers: [] as Array<{ id: number; shard: number; name: string; last_seen_at: Date | null }>,
  submissions: [] as SubmissionRow[],
  unassignedTotal: 0,
};

vi.mock('@/lib/prisma', () => ({
  prisma: {
    // Why a throwing stub: lane membership is now a column, and reading audit rows to rebuild it
    // is the defect this change removes. A regression here must fail loudly, not pass quietly.
    audit_log: {
      findMany: () => {
        throw new Error('the lane board must not read audit_log');
      },
    },
    evaluation_lanes: {
      findMany: async () => stubs.lanes,
    },
    evaluation_workers: {
      findMany: async () => stubs.workers,
    },
    submissions: {
      findMany: async (args: { where: { lane_id: { in: number[] } | null } }) => {
        const laneFilter = args.where.lane_id;
        if (laneFilter === null) {
          return stubs.submissions.filter((row) => row.lane_id === null);
        }
        const ids = new Set(laneFilter.in);
        return stubs.submissions.filter((row) => row.lane_id !== null && ids.has(row.lane_id));
      },
      count: async (args: { where: Record<string, unknown> }) =>
        'participations' in args.where ? 0 : stubs.unassignedTotal,
    },
  },
}));

vi.mock('@/lib/permissions', () => ({ ensurePermission: vi.fn(async () => undefined) }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// Why empty: the registry refresh must be a no-op here so the board reads only its own fixtures.
vi.mock('@/lib/worker-endpoints', () => ({ readConfiguredWorkers: async () => [] }));
// Why null: an unavailable queue makes the board take the database path, which the stubs serve.
vi.mock('@/lib/evaluation-rpc', () => ({
  callEvaluationRpc: async () => null,
  unwrapRpcEnvelope: () => null,
}));

const { getLaneBoard } = await import('@/app/actions/evaluationLaneBoard');

function submissionRow(id: number, laneId: number | null): SubmissionRow {
  return {
    id,
    lane_id: laneId,
    timestamp: new Date('2026-01-01T00:00:00Z'),
    tasks: { name: 'task-a' },
    participations: { user_id: id, users: { username: `user${id}` } },
  };
}

function laneRow(id: number, name: string): LaneRow {
  return { id, name, worker_id: 1, evaluation_workers: { id: 1, name: 'worker-a' } };
}

beforeEach(() => {
  stubs.lanes = [];
  stubs.workers = [];
  stubs.submissions = [];
  stubs.unassignedTotal = 0;
});

describe('getLaneBoard', () => {
  it('reads lanes from the lane table instead of rebuilding them from audit rows', async () => {
    stubs.lanes = [laneRow(1, 'first'), laneRow(2, 'second')];

    const board = await getLaneBoard();

    expect(board.lanes.map((lane) => lane.name)).toEqual(['first', 'second']);
    expect(board.lanes[0].workerName).toBe('worker-a');
  });

  it('exposes the unassigned bucket so work with no lane is never invisible', async () => {
    stubs.unassignedTotal = 12;
    stubs.submissions = [submissionRow(7, null)];

    const board = await getLaneBoard();

    expect(board.unassignedTotal).toBe(12);
    expect(board.unassigned.map((item) => item.submissionId)).toEqual([7]);
    expect(board.unassigned[0].laneId).toBeNull();
  });

  it('caps a single lane so one busy lane cannot crowd out the others', async () => {
    stubs.lanes = [laneRow(1, 'busy')];
    stubs.submissions = Array.from({ length: 260 }, (_, index) => submissionRow(index + 1, 1));

    const board = await getLaneBoard();

    expect(board.lanes[0].items).toHaveLength(200);
  });

  it('separates lane items from the unassigned bucket', async () => {
    stubs.lanes = [laneRow(1, 'first')];
    stubs.submissions = [submissionRow(1, 1), submissionRow(2, null)];

    const board = await getLaneBoard();

    expect(board.lanes[0].items.map((item) => item.submissionId)).toEqual([1]);
    expect(board.unassigned.map((item) => item.submissionId)).toEqual([2]);
  });

  it('reports the waiting source as database when the queue RPC is unavailable', async () => {
    const board = await getLaneBoard();

    expect(board.waitingSource).toBe('database');
  });
});
