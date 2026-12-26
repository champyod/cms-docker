import type { LaneRule, LaneRuleCreateRequest, LanesBoardData } from '@/lib/api/contracts';

export interface WorkerVars {
  readonly laneId: number;
  readonly workerServiceId: number;
  readonly assigned: boolean;
}

export interface RuleCreateVars {
  readonly laneId: number;
  readonly input: LaneRuleCreateRequest;
  readonly tempId: number;
}

export interface RuleDeleteVars {
  readonly ruleId: number;
}

export interface LaneUpdateVars {
  readonly laneId: number;
  readonly update: Parameters<typeof import('@/lib/api/lanes').updateLane>[1];
}

export interface SubmissionVars {
  readonly submissionId: number;
  readonly laneId: number | null;
}

export function nextTempRuleId(board: LanesBoardData): number {
  const ids = board.laneRules.map((rule) => rule.id);
  const lowest = ids.length === 0 ? 0 : Math.min(...ids);
  return lowest <= 0 ? lowest - 1 : -1;
}

export function ruleToInput(rule: LaneRule): LaneRuleCreateRequest {
  return {
    scope: rule.scope,
    submission_id: rule.submission_id,
    user_id: rule.user_id,
    team_id: rule.team_id,
    task_id: rule.task_id,
    contest_id: rule.contest_id,
    priority: rule.priority,
    enabled: rule.enabled,
  };
}

export function applyWorker(board: LanesBoardData, vars: WorkerVars): LanesBoardData {
  const exists = board.laneWorkers.some(
    (entry) => entry.lane_id === vars.laneId && entry.worker_service_id === vars.workerServiceId,
  );
  if (vars.assigned) {
    if (exists) return board;
    return {
      ...board,
      laneWorkers: [...board.laneWorkers, { lane_id: vars.laneId, worker_service_id: vars.workerServiceId }],
    };
  }
  if (!exists) return board;
  return {
    ...board,
    laneWorkers: board.laneWorkers.filter(
      (entry) => !(entry.lane_id === vars.laneId && entry.worker_service_id === vars.workerServiceId),
    ),
  };
}

export function applySubmission(board: LanesBoardData, vars: SubmissionVars): LanesBoardData {
  return {
    ...board,
    queue: board.queue.map((item) =>
      item.submissionId === vars.submissionId ? { ...item, laneId: vars.laneId } : item,
    ),
  };
}
