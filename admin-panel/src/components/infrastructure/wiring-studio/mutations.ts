import type {
  BackboneGraph,
  ExposureRecord,
  LaneRecord,
  LaneRule,
  LaneWorker,
  ServiceRecord,
  WiringRecord,
} from '@/lib/api/contracts';
import { nextLocalId, isWorkerService, parseStudioNodeId } from './model';

export interface EntityAddResult {
  readonly graph: BackboneGraph;
  readonly nodeId?: string;
  readonly edgeId?: string;
}

export type AddKind = 'service' | 'worker' | 'lane' | 'exposure' | 'wiring';

function emptyService(id: number, role: ServiceRecord['role'], name: string): ServiceRecord {
  const isWorker = role === 'Worker';
  return {
    id,
    name,
    role,
    shard: 0,
    host: isWorker ? 'cms-worker' : 'cms-service',
    http_port: isWorker ? 26000 : 25000,
    rpc_port: null,
    db_profile: 'default',
    contest_id: null,
    enabled: true,
    image: 'cms/service',
    pull_policy: 'missing',
  };
}

export function addEntity(graph: BackboneGraph, kind: AddKind): EntityAddResult {
  const id = nextLocalId(graph);
  if (kind === 'service') {
    const service = emptyService(id, 'ContestWebServer', `service-${Math.abs(id)}`);
    return { graph: { ...graph, services: [...graph.services, service] }, nodeId: `service:${id}` };
  }
  if (kind === 'worker') {
    const service = emptyService(id, 'Worker', `worker-${Math.abs(id)}`);
    return { graph: { ...graph, services: [...graph.services, service] }, nodeId: `worker:${id}` };
  }
  if (kind === 'lane') {
    const lane: LaneRecord = {
      id,
      name: `lane-${Math.abs(id)}`,
      default_for_contest_id: null,
      spillover_lane_id: null,
      max_concurrency: null,
      enabled: true,
    };
    return { graph: { ...graph, lanes: [...graph.lanes, lane] }, nodeId: `lane:${id}` };
  }
  if (kind === 'exposure') {
    const target = graph.services.find((service) => !isWorkerService(service));
    if (target === undefined) return { graph };
    const exposure: ExposureRecord = {
      id,
      service_id: target.id,
      hostname: 'example.com',
      path: '/',
      tls: true,
      tailnet: null,
    };
    return { graph: { ...graph, exposures: [...graph.exposures, exposure] }, nodeId: `exposure:${id}` };
  }
  const services = graph.services.filter((service) => !isWorkerService(service));
  if (services.length < 2) return { graph };
  const wiring: WiringRecord = {
    id,
    from_service_id: services[0].id,
    to_service_id: services[1].id,
    relation: 'call',
    enabled: true,
  };
  return { graph: { ...graph, wirings: [...graph.wirings, wiring] }, edgeId: `wiring:${id}` };
}

export function removeNode(graph: BackboneGraph, nodeId: string): BackboneGraph {
  const parsed = parseStudioNodeId(nodeId);
  if (parsed === null) return graph;
  if (parsed.tier === 'exposure') {
    return { ...graph, exposures: graph.exposures.filter((exposure) => exposure.id !== parsed.id) };
  }
  if (parsed.tier === 'lane') {
    return {
      ...graph,
      lanes: graph.lanes
        .filter((lane) => lane.id !== parsed.id)
        .map((lane) => (lane.spillover_lane_id === parsed.id ? { ...lane, spillover_lane_id: null } : lane)),
      laneWorkers: graph.laneWorkers.filter((assignment) => assignment.lane_id !== parsed.id),
      laneRules: graph.laneRules.filter((rule) => rule.lane_id !== parsed.id),
    };
  }
  if (parsed.tier === 'worker') {
    return {
      ...graph,
      services: graph.services.filter((service) => service.id !== parsed.id),
      laneWorkers: graph.laneWorkers.filter((assignment) => assignment.worker_service_id !== parsed.id),
    };
  }
  return {
    ...graph,
    services: graph.services.filter((service) => service.id !== parsed.id),
    wirings: graph.wirings.filter(
      (wiring) => wiring.from_service_id !== parsed.id && wiring.to_service_id !== parsed.id,
    ),
    exposures: graph.exposures.filter((exposure) => exposure.service_id !== parsed.id),
    laneWorkers: graph.laneWorkers.filter((assignment) => assignment.worker_service_id !== parsed.id),
  };
}

export function removeEdge(graph: BackboneGraph, edgeId: string): BackboneGraph {
  const [prefix, first, second] = edgeId.split(':');
  const firstId = Number.parseInt(first ?? '', 10);
  const secondId = Number.parseInt(second ?? '', 10);
  if (prefix === 'wiring') {
    return { ...graph, wirings: graph.wirings.filter((wiring) => wiring.id !== firstId) };
  }
  if (prefix === 'exposure') {
    return { ...graph, exposures: graph.exposures.filter((exposure) => exposure.id !== firstId) };
  }
  if (prefix === 'lane_worker') {
    return {
      ...graph,
      laneWorkers: graph.laneWorkers.filter(
        (assignment) =>
          !(assignment.lane_id === firstId && assignment.worker_service_id === secondId),
      ),
    };
  }
  if (prefix === 'spillover') {
    return {
      ...graph,
      lanes: graph.lanes.map((lane) =>
        lane.id === firstId ? { ...lane, spillover_lane_id: null } : lane,
      ),
    };
  }
  return graph;
}

export function connectNodes(
  graph: BackboneGraph,
  sourceId: string,
  targetId: string,
): BackboneGraph {
  const source = parseStudioNodeId(sourceId);
  const target = parseStudioNodeId(targetId);
  if (source === null || target === null) return graph;
  const sourceService = graph.services.find((service) => service.id === source.id);
  const targetService = graph.services.find((service) => service.id === target.id);
  if (source.tier === 'lane' && target.tier === 'worker' && targetService !== undefined) {
    const exists = graph.laneWorkers.some(
      (assignment) => assignment.lane_id === source.id && assignment.worker_service_id === target.id,
    );
    if (exists) return graph;
    const assignment: LaneWorker = { lane_id: source.id, worker_service_id: target.id };
    return { ...graph, laneWorkers: [...graph.laneWorkers, assignment] };
  }
  if (
    sourceService !== undefined &&
    targetService !== undefined &&
    !isWorkerService(sourceService) &&
    !isWorkerService(targetService) &&
    source.id !== target.id
  ) {
    const wiring: WiringRecord = {
      id: nextLocalId(graph),
      from_service_id: source.id,
      to_service_id: target.id,
      relation: 'call',
      enabled: true,
    };
    return { ...graph, wirings: [...graph.wirings, wiring] };
  }
  return graph;
}

export function nextRule(graph: BackboneGraph, laneId: number): LaneRule {
  return {
    id: nextLocalId(graph),
    lane_id: laneId,
    scope: 'default',
    submission_id: null,
    user_id: null,
    team_id: null,
    task_id: null,
    contest_id: null,
    priority: graph.laneRules.length + 1,
    enabled: true,
  };
}
