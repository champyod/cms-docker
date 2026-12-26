import type {
  LaneRecord,
  LaneRule,
  LaneRuleCreateRequest,
  LanesBoardData,
  QueuedSubmission,
  ServiceRecord,
  WorkerNodeView,
} from '@/lib/api/contracts';
import { matchWorkerLive } from '@/components/infrastructure/wiring-studio/flow-elements';

export const RULE_SCOPE_ORDER = [
  'submission',
  'user_contest',
  'team_contest',
  'task',
  'contest',
  'default',
] as const;

export type RuleScope = (typeof RULE_SCOPE_ORDER)[number];

export function scopeRank(scope: string): number {
  const index = (RULE_SCOPE_ORDER as readonly string[]).indexOf(scope);
  return index === -1 ? RULE_SCOPE_ORDER.length : index;
}

export function sortLaneRules(rules: readonly LaneRule[]): LaneRule[] {
  return [...rules].sort(
    (left, right) =>
      scopeRank(left.scope) - scopeRank(right.scope) ||
      left.priority - right.priority ||
      left.id - right.id,
  );
}

export interface RuleChip {
  readonly chipId: number;
  readonly scope: 'user_contest' | 'team_contest' | 'task';
  readonly userId?: number;
  readonly contestId?: number;
  readonly teamId?: number;
  readonly taskId?: number;
}

export function newRuleChip(sequence: number, scope: RuleChip['scope']): RuleChip {
  return {
    chipId: sequence,
    scope,
    userId: scope === 'user_contest' ? 1 : undefined,
    teamId: scope === 'team_contest' ? 1 : undefined,
    contestId: scope === 'task' ? undefined : 1,
    taskId: scope === 'task' ? 1 : undefined,
  };
}

export function chipToRuleRequest(chip: RuleChip): LaneRuleCreateRequest {
  return {
    scope: chip.scope,
    user_id: chip.scope === 'user_contest' ? (chip.userId ?? null) : null,
    team_id: chip.scope === 'team_contest' ? (chip.teamId ?? null) : null,
    contest_id: chip.scope === 'task' ? null : (chip.contestId ?? null),
    task_id: chip.scope === 'task' ? (chip.taskId ?? null) : null,
    submission_id: null,
  };
}

export function laneWorkersFor(board: LanesBoardData, laneId: number): ServiceRecord[] {
  const workerIds = new Set(
    board.laneWorkers.filter((entry) => entry.lane_id === laneId).map((entry) => entry.worker_service_id),
  );
  return board.workerServices.filter((service) => workerIds.has(service.id));
}

export function unassignedWorkers(board: LanesBoardData): ServiceRecord[] {
  const assigned = new Set(board.laneWorkers.map((entry) => entry.worker_service_id));
  return board.workerServices.filter((service) => !assigned.has(service.id));
}

export function laneRulesFor(board: LanesBoardData, laneId: number): LaneRule[] {
  return sortLaneRules(board.laneRules.filter((rule) => rule.lane_id === laneId));
}

export function laneQueue(board: LanesBoardData, laneId: number): QueuedSubmission[] {
  return board.queue.filter((item) => item.laneId === laneId);
}

export function incomingQueue(board: LanesBoardData): QueuedSubmission[] {
  return board.queue.filter((item) => item.laneId === null);
}

export function workerLiveMap(
  board: LanesBoardData,
  workers: readonly WorkerNodeView[],
): Record<number, WorkerNodeView> {
  return matchWorkerLive({ services: board.workerServices }, workers);
}

export function laneName(board: LanesBoardData, laneId: number | null): string | null {
  if (laneId === null) return null;
  return board.lanes.find((lane) => lane.id === laneId)?.name ?? null;
}

export function ruleSelectors(rule: LaneRule): string {
  const parts: string[] = [];
  if (rule.submission_id !== null) parts.push(`submission ${rule.submission_id}`);
  if (rule.user_id !== null) parts.push(`user ${rule.user_id}`);
  if (rule.team_id !== null) parts.push(`team ${rule.team_id}`);
  if (rule.task_id !== null) parts.push(`task ${rule.task_id}`);
  if (rule.contest_id !== null) parts.push(`contest ${rule.contest_id}`);
  return parts.length === 0 ? 'default' : parts.join(', ');
}

export function wouldCreateSpilloverCycle(
  lanes: readonly LaneRecord[],
  laneId: number,
  spilloverId: number | null,
): boolean {
  if (spilloverId === null) return false;
  if (spilloverId === laneId) return true;
  const byId = new Map(lanes.map((lane) => [lane.id, lane]));
  const seen = new Set<number>([laneId]);
  let current: number | null | undefined = spilloverId;
  while (current !== null && current !== undefined) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = byId.get(current)?.spillover_lane_id;
  }
  return false;
}

export type LanesDragSource =
  | { readonly kind: 'worker'; readonly workerServiceId: number; readonly label: string }
  | { readonly kind: 'rule'; readonly chip: RuleChip }
  | { readonly kind: 'submission'; readonly submissionId: number; readonly fromLaneId: number | null; readonly label: string };

export type LanesDropTarget =
  | { readonly kind: 'lane'; readonly laneId: number }
  | { readonly kind: 'incoming' };

export type LanesDropPlan =
  | { readonly kind: 'assign-worker'; readonly laneId: number; readonly workerServiceId: number }
  | { readonly kind: 'create-rule'; readonly laneId: number; readonly chip: RuleChip }
  | {
      readonly kind: 'assign-submission';
      readonly submissionId: number;
      readonly laneId: number;
      readonly fromLaneId: number | null;
    }
  | { readonly kind: 'unassign-submission'; readonly submissionId: number; readonly fromLaneId: number }
  | { readonly kind: 'noop' };

export function planDrop(
  board: LanesBoardData,
  source: LanesDragSource | null,
  target: LanesDropTarget | null,
): LanesDropPlan {
  if (source === null || target === null) return { kind: 'noop' };
  if (target.kind === 'incoming') {
    if (source.kind !== 'submission' || source.fromLaneId === null) return { kind: 'noop' };
    return { kind: 'unassign-submission', submissionId: source.submissionId, fromLaneId: source.fromLaneId };
  }
  if (!board.lanes.some((lane) => lane.id === target.laneId)) return { kind: 'noop' };
  if (source.kind === 'worker') {
    const exists = board.workerServices.some((service) => service.id === source.workerServiceId);
    if (!exists) return { kind: 'noop' };
    const already = board.laneWorkers.some(
      (entry) => entry.lane_id === target.laneId && entry.worker_service_id === source.workerServiceId,
    );
    if (already) return { kind: 'noop' };
    return { kind: 'assign-worker', laneId: target.laneId, workerServiceId: source.workerServiceId };
  }
  if (source.kind === 'rule') {
    return { kind: 'create-rule', laneId: target.laneId, chip: source.chip };
  }
  if (source.fromLaneId === target.laneId) return { kind: 'noop' };
  return {
    kind: 'assign-submission',
    submissionId: source.submissionId,
    laneId: target.laneId,
    fromLaneId: source.fromLaneId,
  };
}
