import type { BackboneGraph, LaneRecord, LaneRule, ServiceRecord } from '@/lib/api/contracts';
import { PROXY_SERVICE_ROLE } from '@/lib/service-wiring-contract';

export type BackboneProblemArea =
  | 'service'
  | 'wiring'
  | 'exposure'
  | 'lane'
  | 'lane_worker'
  | 'lane_rule';

export interface BackboneProblem {
  readonly area: BackboneProblemArea;
  readonly message: string;
  readonly nodeId?: string;
}

export interface BackboneValidation {
  readonly errors: readonly BackboneProblem[];
  readonly warnings: readonly BackboneProblem[];
}

export function normalizeRoutePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return '/';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash;
}

export function routeKey(hostname: string, path: string): string {
  const host = hostname.trim().toLowerCase();
  return `${host}${normalizeRoutePath(path)}`;
}

function indexServices(services: readonly ServiceRecord[]): Map<number, ServiceRecord> {
  return new Map(services.map((service) => [service.id, service]));
}

export function findServiceCycle(graph: BackboneGraph): number[] | null {
  const adjacency = new Map<number, number[]>();
  for (const wiring of graph.wirings) {
    const list = adjacency.get(wiring.from_service_id) ?? [];
    list.push(wiring.to_service_id);
    adjacency.set(wiring.from_service_id, list);
  }
  const visited = new Set<number>();
  const active = new Set<number>();
  const stack: number[] = [];

  const walk = (node: number): number[] | null => {
    visited.add(node);
    active.add(node);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      if (active.has(next)) return [...stack, next];
      if (!visited.has(next)) {
        const found = walk(next);
        if (found !== null) return found;
      }
    }
    stack.pop();
    active.delete(node);
    return null;
  };

  for (const start of adjacency.keys()) {
    if (!visited.has(start)) {
      const found = walk(start);
      if (found !== null) return found;
    }
  }
  return null;
}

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

export function serviceProblems(
  services: readonly ServiceRecord[],
  errors: BackboneProblem[],
): void {
  const seen = new Set<number>();
  for (const service of services) {
    if (seen.has(service.id)) {
      errors.push({ area: 'service', message: `duplicate service id ${service.id}`, nodeId: `service:${service.id}` });
    }
    seen.add(service.id);
    if (service.name.trim() === '') {
      errors.push({ area: 'service', message: `service ${service.id} has no name`, nodeId: `service:${service.id}` });
    }
    if (service.host.trim() === '') {
      errors.push({ area: 'service', message: `service ${service.name} has no host`, nodeId: `service:${service.id}` });
    }
    for (const [field, port] of [['http_port', service.http_port], ['rpc_port', service.rpc_port]] as const) {
      if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
        errors.push({ area: 'service', message: `service ${service.name} has an invalid ${field}`, nodeId: `service:${service.id}` });
      }
    }
    if (service.role === PROXY_SERVICE_ROLE && service.contest_id === null) {
      errors.push({
        area: 'service',
        message: `service ${service.name} is a ${PROXY_SERVICE_ROLE} that names no contest`,
        nodeId: `service:${service.id}`,
      });
    }
  }
}

export function wiringProblems(
  graph: BackboneGraph,
  errors: BackboneProblem[],
  warnings: BackboneProblem[],
): void {
  const byId = indexServices(graph.services);
  const seen = new Set<string>();
  for (const wiring of graph.wirings) {
    const from = byId.get(wiring.from_service_id);
    const to = byId.get(wiring.to_service_id);
    if (from === undefined || to === undefined) {
      errors.push({
        area: 'wiring',
        message: `wiring ${wiring.from_service_id} -> ${wiring.to_service_id} names a service that does not exist`,
      });
      continue;
    }
    if (wiring.from_service_id === wiring.to_service_id) {
      errors.push({ area: 'wiring', message: `wiring ${from.name} -> ${to.name} loops back to itself` });
    }
    if (wiring.relation.trim() === '') {
      errors.push({ area: 'wiring', message: `wiring ${from.name} -> ${to.name} has no relation`, nodeId: `service:${from.id}` });
    }
    if (from.role === 'EvaluationService' && to.role === 'Worker') {
      errors.push({
        area: 'wiring',
        message: `direct ${from.name} -> ${to.name} wire refused: workers are reached through a lane, never directly`,
        nodeId: `service:${to.id}`,
      });
    }
    const key = `${wiring.from_service_id}->${wiring.to_service_id}:${wiring.relation}`;
    if (seen.has(key)) {
      warnings.push({ area: 'wiring', message: `duplicate wire ${from.name} -> ${to.name} (${wiring.relation})` });
    }
    seen.add(key);
  }
  const cycle = findServiceCycle(graph);
  if (cycle !== null) {
    const names = cycle.map((id) => byId.get(id)?.name ?? `#${id}`);
    errors.push({ area: 'wiring', message: `service wiring cycle: ${names.join(' -> ')}` });
  }
}

export function exposureProblems(
  graph: BackboneGraph,
  errors: BackboneProblem[],
): void {
  const byId = indexServices(graph.services);
  const routes = new Map<string, number>();
  for (const exposure of graph.exposures) {
    const service = byId.get(exposure.service_id);
    if (service === undefined) {
      errors.push({
        area: 'exposure',
        message: `exposure #${exposure.id} names service ${exposure.service_id}, which does not exist`,
        nodeId: `exposure:${exposure.id}`,
      });
      continue;
    }
    if (!service.enabled) {
      errors.push({
        area: 'exposure',
        message: `exposure #${exposure.id} targets disabled service ${service.name}`,
        nodeId: `exposure:${exposure.id}`,
      });
    }
    if (service.http_port === null) {
      errors.push({
        area: 'exposure',
        message: `exposure #${exposure.id} targets ${service.name}, which has no http port`,
        nodeId: `exposure:${exposure.id}`,
      });
    }
    const key = routeKey(exposure.hostname, exposure.path);
    const clash = routes.get(key);
    if (clash !== undefined) {
      errors.push({
        area: 'exposure',
        message: `exposures #${clash} and #${exposure.id} claim the same route ${key}`,
        nodeId: `exposure:${exposure.id}`,
      });
    } else {
      routes.set(key, exposure.id);
    }
  }
}

export function laneProblems(
  graph: BackboneGraph,
  errors: BackboneProblem[],
  warnings: BackboneProblem[],
): void {
  const lanes = new Map(graph.lanes.map((lane) => [lane.id, lane]));
  const services = indexServices(graph.services);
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

function positionProblems(graph: BackboneGraph, warnings: BackboneProblem[]): void {
  const known = new Set<string>([
    ...graph.exposures.map((exposure) => `exposure:${exposure.id}`),
    ...graph.services.filter((service) => service.role !== 'Worker').map((service) => `service:${service.id}`),
    ...graph.lanes.map((lane) => `lane:${lane.id}`),
    ...graph.services.filter((service) => service.role === 'Worker').map((service) => `worker:${service.id}`),
  ]);
  for (const key of Object.keys(graph.positions)) {
    if (!known.has(key)) {
      warnings.push({ area: 'lane', message: `saved position names unknown node ${key}` });
    }
  }
}

export function validateBackboneGraph(graph: BackboneGraph): BackboneValidation {
  const errors: BackboneProblem[] = [];
  const warnings: BackboneProblem[] = [];
  serviceProblems(graph.services, errors);
  wiringProblems(graph, errors, warnings);
  exposureProblems(graph, errors);
  laneProblems(graph, errors, warnings);
  ruleProblems(graph, errors);
  positionProblems(graph, warnings);
  return { errors, warnings };
}
