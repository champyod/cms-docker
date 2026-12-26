import type { BackboneGraph, LaneRecord, LaneRule } from '@/lib/api/contracts';
import type { BackboneProblem } from './invariants';

export function findLaneSpilloverCycle(lanes: readonly LaneRecord[]): number[] | null {
  const spillover = new Map<number, number>();
  for (const lane of lanes) {
    if (lane.spillover_lane_id !== null) spillover.set(lane.id, lane.spillover_lane_id);
  }
  for (const start of spillover.keys()) {
    const seen = new Set<number>([start]);
    let current = spillover.get(start);
    while (current !== undefined) {
      if (seen.has(current)) return [...seen, current];
      seen.add(current);
      current = spillover.get(current);
    }
  }
  return null;
}

export function laneProblems(
  graph: BackboneGraph,
  errors: BackboneProblem[],
  warnings: BackboneProblem[],
): void {
  const lanes = new Map(graph.lanes.map((lane) => [lane.id, lane]));
  const services = new Map(graph.services.map((service) => [service.id, service]));
  const contestsWithDefault = new Map<number, number>();
  for (const lane of graph.lanes) {
    if (lane.name.trim() === '') {
      errors.push({ area: 'lane', message: `lane ${lane.id} has no name`, nodeId: `lane:${lane.id}` });
    }
    if (lane.max_concurrency !== null && lane.max_concurrency < 1) {
      errors.push({ area: 'lane', message: `lane ${lane.name} has a non-positive concurrency cap`, nodeId: `lane:${lane.id}` });
    }
    if (lane.default_for_contest_id !== null) {
      const existing = contestsWithDefault.get(lane.default_for_contest_id);
      if (existing !== undefined) {
        errors.push({
          area: 'lane',
          message: `lanes ${existing} and ${lane.id} both claim to be the default for contest ${lane.default_for_contest_id}`,
          nodeId: `lane:${lane.id}`,
        });
      } else {
        contestsWithDefault.set(lane.default_for_contest_id, lane.id);
      }
    }
    if (lane.spillover_lane_id !== null) {
      if (lane.spillover_lane_id === lane.id) {
        errors.push({ area: 'lane', message: `lane ${lane.name} spills over to itself`, nodeId: `lane:${lane.id}` });
      } else if (!lanes.has(lane.spillover_lane_id)) {
        errors.push({
          area: 'lane',
          message: `lane ${lane.name} spills over to lane ${lane.spillover_lane_id}, which does not exist`,
          nodeId: `lane:${lane.id}`,
        });
      }
    }
  }
  const spilloverCycle = findLaneSpilloverCycle(graph.lanes);
  if (spilloverCycle !== null) {
    errors.push({ area: 'lane', message: `lane spillover cycle: ${spilloverCycle.join(' -> ')}` });
  }
  const pairs = new Set<string>();
  for (const assignment of graph.laneWorkers) {
    if (!lanes.has(assignment.lane_id)) {
      errors.push({ area: 'lane_worker', message: `lane worker names lane ${assignment.lane_id}, which does not exist` });
    }
    const worker = services.get(assignment.worker_service_id);
    if (worker === undefined) {
      errors.push({ area: 'lane_worker', message: `lane worker names service ${assignment.worker_service_id}, which does not exist` });
    } else if (worker.role !== 'Worker') {
      errors.push({
        area: 'lane_worker',
        message: `lane ${assignment.lane_id} assigns ${worker.name}, which is not a Worker service`,
        nodeId: `lane:${assignment.lane_id}`,
      });
    }
    const key = `${assignment.lane_id}:${assignment.worker_service_id}`;
    if (pairs.has(key)) {
      errors.push({ area: 'lane_worker', message: `worker ${assignment.worker_service_id} is assigned to lane ${assignment.lane_id} twice` });
    }
    pairs.add(key);
  }
  for (const lane of graph.lanes) {
    if (!lane.enabled) continue;
    const assigned = graph.laneWorkers.some((assignment) => assignment.lane_id === lane.id);
    if (!assigned) {
      warnings.push({ area: 'lane', message: `lane ${lane.name} is enabled but has no worker assigned`, nodeId: `lane:${lane.id}` });
    }
  }
}

export function ruleProblems(graph: BackboneGraph, errors: BackboneProblem[]): void {
  const lanes = new Set(graph.lanes.map((lane) => lane.id));
  for (const rule of graph.laneRules) {
    if (!lanes.has(rule.lane_id)) {
      errors.push({ area: 'lane_rule', message: `rule ${rule.id} names lane ${rule.lane_id}, which does not exist` });
    }
    const missing = missingRuleSelectors(rule);
    if (missing !== null) {
      errors.push({
        area: 'lane_rule',
        message: `rule ${rule.id} (${rule.scope}) is missing ${missing}`,
        nodeId: `lane:${rule.lane_id}`,
      });
    }
  }
}

function missingRuleSelectors(rule: LaneRule): string | null {
  switch (rule.scope) {
    case 'submission':
      return rule.submission_id === null ? 'submission_id' : null;
    case 'user_contest':
      if (rule.user_id === null) return 'user_id';
      return rule.contest_id === null ? 'contest_id' : null;
    case 'team_contest':
      if (rule.team_id === null) return 'team_id';
      return rule.contest_id === null ? 'contest_id' : null;
    case 'task':
      return rule.task_id === null ? 'task_id' : null;
    case 'contest':
      return rule.contest_id === null ? 'contest_id' : null;
    case 'default':
      return null;
  }
}
