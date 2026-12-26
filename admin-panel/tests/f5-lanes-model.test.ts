import { describe, expect, it } from 'vitest';

import type { LanesBoardData, LaneRule, ServiceRecord } from '@/lib/api/contracts';
import {
  chipToRuleRequest,
  incomingQueue,
  laneQueue,
  laneRulesFor,
  laneWorkersFor,
  newRuleChip,
  planDrop,
  ruleSelectors,
  sortLaneRules,
  unassignedWorkers,
  wouldCreateSpilloverCycle,
  type LanesDragSource,
  type LanesDropTarget,
} from '@/components/evaluation/lanes-board/lanes-model';

function rule(id: number, laneId: number, scope: LaneRule['scope'], overrides: Partial<LaneRule> = {}): LaneRule {
  return {
    id,
    lane_id: laneId,
    scope,
    submission_id: null,
    user_id: null,
    team_id: null,
    task_id: null,
    contest_id: null,
    priority: 1,
    enabled: true,
    ...overrides,
  };
}

function worker(id: number, name: string): ServiceRecord {
  return {
    id,
    name,
    role: 'Worker',
    shard: 0,
    host: `cms-${name}`,
    http_port: 26000 + id,
    rpc_port: null,
    db_profile: 'default',
    contest_id: null,
    enabled: true,
    image: 'cms/worker',
    pull_policy: 'missing',
  };
}

function board(): LanesBoardData {
  return {
    lanes: [
      { id: 1, name: 'contest-3 default', default_for_contest_id: 3, spillover_lane_id: 2, max_concurrency: 2, enabled: true },
      { id: 2, name: 'overflow', default_for_contest_id: null, spillover_lane_id: null, max_concurrency: null, enabled: true },
    ],
    laneWorkers: [{ lane_id: 1, worker_service_id: 10 }],
    laneRules: [
      rule(1, 1, 'default'),
      rule(2, 1, 'task', { task_id: 4 }),
      rule(3, 1, 'submission', { submission_id: 7 }),
      rule(4, 1, 'user_contest', { user_id: 5, contest_id: 3 }),
      rule(5, 1, 'team_contest', { team_id: 6, contest_id: 3 }),
      rule(6, 1, 'contest', { contest_id: 3 }),
    ],
    workerServices: [worker(10, 'worker-0'), worker(11, 'worker-1')],
    queue: [
      { submissionId: 101, username: 'ada', taskName: 'sum', contestId: 3, submittedAt: '2026-09-01T10:00:00.000Z', laneId: null },
      { submissionId: 102, username: 'bob', taskName: 'sum', contestId: 3, submittedAt: '2026-09-01T10:01:00.000Z', laneId: 1 },
    ],
  };
}

describe('the Lanes Board model', () => {
  it('sorts lane rules by the routing precedence order', () => {
    const sorted = sortLaneRules(board().laneRules);
    expect(sorted.map((row) => row.scope)).toEqual([
      'submission',
      'user_contest',
      'team_contest',
      'task',
      'contest',
      'default',
    ]);
    expect(laneRulesFor(board(), 1).map((row) => row.id)).toEqual([3, 4, 5, 2, 6, 1]);
    expect(ruleSelectors(rule(9, 1, 'default'))).toBe('default');
    expect(ruleSelectors(rule(9, 1, 'user_contest', { user_id: 5, contest_id: 3 }))).toBe('user 5, contest 3');
  });

  it('splits workers, lanes and incoming queue views from one board', () => {
    const data = board();
    expect(unassignedWorkers(data).map((row) => row.id)).toEqual([11]);
    expect(laneWorkersFor(data, 1).map((row) => row.id)).toEqual([10]);
    expect(laneQueue(data, 1).map((row) => row.submissionId)).toEqual([102]);
    expect(incomingQueue(data).map((row) => row.submissionId)).toEqual([101]);
  });

  it('builds rule chips and their create requests', () => {
    const userChip = newRuleChip(1, 'user_contest');
    expect(chipToRuleRequest({ ...userChip, userId: 5, contestId: 3 })).toEqual({
      scope: 'user_contest',
      user_id: 5,
      team_id: null,
      contest_id: 3,
      task_id: null,
      submission_id: null,
    });
    const taskChip = newRuleChip(2, 'task');
    expect(chipToRuleRequest({ ...taskChip, taskId: 9 })).toMatchObject({
      scope: 'task',
      task_id: 9,
      contest_id: null,
    });
  });

  it('rejects spillover cycles but allows a clean target', () => {
    const lanes = board().lanes;
    expect(wouldCreateSpilloverCycle(lanes, 1, 1)).toBe(true);
    expect(wouldCreateSpilloverCycle(lanes, 1, 2)).toBe(false);
    expect(wouldCreateSpilloverCycle([{ ...lanes[0], spillover_lane_id: null }, { ...lanes[1], spillover_lane_id: 1 }], 1, 2)).toBe(true);
    expect(wouldCreateSpilloverCycle(lanes, 1, null)).toBe(false);
  });

  it('plans drops for workers, rule chips, submissions and the incoming dock', () => {
    const data = board();
    const worker: LanesDragSource = { kind: 'worker', workerServiceId: 11, label: 'worker-1' };
    const sameWorker: LanesDragSource = { kind: 'worker', workerServiceId: 10, label: 'worker-0' };
    const chip = newRuleChip(1, 'task');
    const chipSource: LanesDragSource = { kind: 'rule', chip };
    const incoming: LanesDragSource = { kind: 'submission', submissionId: 101, fromLaneId: null, label: 'ada' };
    const inLane: LanesDragSource = { kind: 'submission', submissionId: 102, fromLaneId: 1, label: 'bob' };
    const lane1: LanesDropTarget = { kind: 'lane', laneId: 1 };
    const lane2: LanesDropTarget = { kind: 'lane', laneId: 2 };
    const incomingTarget: LanesDropTarget = { kind: 'incoming' };

    expect(planDrop(data, worker, lane1)).toEqual({ kind: 'assign-worker', laneId: 1, workerServiceId: 11 });
    expect(planDrop(data, sameWorker, lane1)).toEqual({ kind: 'noop' });
    expect(planDrop(data, chipSource, lane2)).toEqual({ kind: 'create-rule', laneId: 2, chip });
    expect(planDrop(data, incoming, lane1)).toEqual({
      kind: 'assign-submission',
      submissionId: 101,
      laneId: 1,
      fromLaneId: null,
    });
    expect(planDrop(data, inLane, lane1)).toEqual({ kind: 'noop' });
    expect(planDrop(data, inLane, lane2)).toEqual({
      kind: 'assign-submission',
      submissionId: 102,
      laneId: 2,
      fromLaneId: 1,
    });
    expect(planDrop(data, inLane, incomingTarget)).toEqual({
      kind: 'unassign-submission',
      submissionId: 102,
      fromLaneId: 1,
    });
    expect(planDrop(data, incoming, incomingTarget)).toEqual({ kind: 'noop' });
    expect(planDrop(data, worker, { kind: 'lane', laneId: 999 })).toEqual({ kind: 'noop' });
    expect(planDrop(data, sourceOrNull(), lane1)).toEqual({ kind: 'noop' });
  });
});

function sourceOrNull(): LanesDragSource | null {
  return null;
}
