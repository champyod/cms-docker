import type {
  BackboneGraph,
  ExposureRecord,
  LaneRecord,
  LaneRule,
  ServiceRecord,
} from '@/lib/api/contracts';

export const STUDIO_TIERS = ['exposure', 'service', 'lane', 'worker'] as const;

export type StudioTier = (typeof STUDIO_TIERS)[number];

export interface StudioNode {
  readonly id: string;
  readonly tier: StudioTier;
  readonly entityId: number;
  readonly label: string;
  readonly sublabel: string;
  readonly enabled: boolean;
}

function exposureNodeId(id: number): string {
  return `exposure:${id}`;
}

function serviceNodeId(id: number): string {
  return `service:${id}`;
}

function laneNodeId(id: number): string {
  return `lane:${id}`;
}

function workerNodeId(id: number): string {
  return `worker:${id}`;
}

export function isWorkerService(service: ServiceRecord): boolean {
  return service.role === 'Worker';
}

export function parseStudioNodeId(nodeId: string): { tier: StudioTier; id: number } | null {
  const [kind, raw] = nodeId.split(':');
  if (!STUDIO_TIERS.includes(kind as StudioTier)) return null;
  const id = Number.parseInt(raw ?? '', 10);
  if (!Number.isInteger(id)) return null;
  return { tier: kind as StudioTier, id };
}

function exposureNode(exposure: ExposureRecord): StudioNode {
  const host = exposure.hostname.trim() === '' ? '(path only)' : exposure.hostname.trim();
  return {
    id: exposureNodeId(exposure.id),
    tier: 'exposure',
    entityId: exposure.id,
    label: `${host}${exposure.path === '' ? '/' : exposure.path}`,
    sublabel: exposure.tls ? 'tls exposure' : 'plain exposure',
    enabled: true,
  };
}

function serviceNode(service: ServiceRecord): StudioNode {
  return {
    id: serviceNodeId(service.id),
    tier: 'service',
    entityId: service.id,
    label: service.name,
    sublabel: `${service.role} · shard ${service.shard}`,
    enabled: service.enabled,
  };
}

function laneNode(lane: LaneRecord): StudioNode {
  return {
    id: laneNodeId(lane.id),
    tier: 'lane',
    entityId: lane.id,
    label: lane.name,
    sublabel: lane.default_for_contest_id === null
      ? 'custom lane'
      : `default lane for contest ${lane.default_for_contest_id}`,
    enabled: lane.enabled,
  };
}

function workerNode(service: ServiceRecord): StudioNode {
  return {
    id: workerNodeId(service.id),
    tier: 'worker',
    entityId: service.id,
    label: service.name,
    sublabel: `${service.host}:${service.http_port ?? '?'}`,
    enabled: service.enabled,
  };
}

export function studioNodes(graph: BackboneGraph): StudioNode[] {
  return [
    ...graph.exposures.map(exposureNode),
    ...graph.services.filter((service) => !isWorkerService(service)).map(serviceNode),
    ...graph.lanes.map(laneNode),
    ...graph.services.filter(isWorkerService).map(workerNode),
  ];
}

export function laneRulesFor(graph: BackboneGraph, laneId: number): LaneRule[] {
  return graph.laneRules.filter((rule) => rule.lane_id === laneId);
}

export function workerServices(graph: BackboneGraph): ServiceRecord[] {
  return graph.services.filter(isWorkerService);
}

export function nonWorkerServices(graph: BackboneGraph): ServiceRecord[] {
  return graph.services.filter((service) => !isWorkerService(service));
}

export function nextLocalId(graph: BackboneGraph): number {
  const ids = [
    ...graph.services.map((row) => row.id),
    ...graph.wirings.map((row) => row.id),
    ...graph.exposures.map((row) => row.id),
    ...graph.lanes.map((row) => row.id),
    ...graph.laneRules.map((row) => row.id),
  ];
  const lowest = ids.length === 0 ? 0 : Math.min(...ids);
  return lowest <= 0 ? lowest - 1 : -1;
}

export type { ExposureRecord, LaneRecord, LaneRule, ServiceRecord };
