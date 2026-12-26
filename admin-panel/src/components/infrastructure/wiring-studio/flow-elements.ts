import type { Edge, Node } from '@xyflow/react';

import type { BackboneGraph, NodePosition, ServiceRecord, WorkerNodeView } from '@/lib/api/contracts';
import { laneRulesFor, studioNodes, type StudioNode } from './model';

export type StudioNodeData = {
  node: StudioNode;
  live?: WorkerNodeView;
  ruleCount: number;
  workerCount: number;
  selected: boolean;
} & Record<string, unknown>;

export type StudioEdgeKind = 'exposure' | 'wiring' | 'lane_worker' | 'spillover';

export type StudioEdgeData = {
  kind: StudioEdgeKind;
  label?: string;
  animated: boolean;
  selected: boolean;
} & Record<string, unknown>;

export type StudioFlowNode = Node<StudioNodeData, 'studio'>;
export type StudioFlowEdge = Edge<StudioEdgeData, 'studio'>;

function serviceNodeId(service: { id: number; role: string }): string {
  return service.role === 'Worker' ? `worker:${service.id}` : `service:${service.id}`;
}

/** Pairs each worker service row with the live worker reading that names the same address. */
export function matchWorkerLive(
  graph: { readonly services: readonly ServiceRecord[] },
  workers: readonly WorkerNodeView[],
): Record<number, WorkerNodeView> {
  const matched: Record<number, WorkerNodeView> = {};
  for (const service of graph.services) {
    if (service.role !== 'Worker') continue;
    const live = workers.find(
      (worker) =>
        (worker.host === service.host && worker.port === service.http_port) ||
        worker.id === service.name ||
        (worker.shard !== null && worker.shard === service.shard && worker.host === service.host),
    );
    if (live !== undefined) matched[service.id] = live;
  }
  return matched;
}

export function buildFlowNodes(
  graph: BackboneGraph,
  positions: Record<string, NodePosition>,
  liveByServiceId: Record<number, WorkerNodeView>,
  selectedNodeId: string | null,
): StudioFlowNode[] {
  return studioNodes(graph).map((node) => ({
    id: node.id,
    type: 'studio',
    position: positions[node.id] ?? { x: 0, y: 0 },
    data: {
      node,
      live: node.tier === 'worker' ? liveByServiceId[node.entityId] : undefined,
      ruleCount: node.tier === 'lane' ? laneRulesFor(graph, node.entityId).length : 0,
      workerCount: node.tier === 'lane'
        ? graph.laneWorkers.filter((assignment) => assignment.lane_id === node.entityId).length
        : 0,
      selected: node.id === selectedNodeId,
    },
    draggable: true,
    connectable: true,
  }));
}

export function buildFlowEdges(
  graph: BackboneGraph,
  liveByServiceId: Record<number, WorkerNodeView>,
  selectedEdgeId: string | null,
): StudioFlowEdge[] {
  const edges: StudioFlowEdge[] = [];
  const services = new Map(graph.services.map((service) => [service.id, service]));
  const nodeOf = (serviceId: number): string | null => {
    const service = services.get(serviceId);
    return service === undefined ? null : serviceNodeId(service);
  };

  for (const exposure of graph.exposures) {
    const target = nodeOf(exposure.service_id);
    if (target === null) continue;
    const id = `exposure:${exposure.id}`;
    edges.push({
      id,
      source: `exposure:${exposure.id}`,
      target,
      type: 'studio',
      data: { kind: 'exposure', animated: false, selected: id === selectedEdgeId },
    });
  }
  for (const wiring of graph.wirings) {
    const source = nodeOf(wiring.from_service_id);
    const target = nodeOf(wiring.to_service_id);
    if (source === null || target === null) continue;
    const id = `wiring:${wiring.id}`;
    edges.push({
      id,
      source,
      target,
      type: 'studio',
      label: wiring.relation,
      data: { kind: 'wiring', label: wiring.relation, animated: false, selected: id === selectedEdgeId },
    });
  }
  for (const assignment of graph.laneWorkers) {
    const target = nodeOf(assignment.worker_service_id);
    if (target === null) continue;
    const live = liveByServiceId[assignment.worker_service_id];
    const id = `lane_worker:${assignment.lane_id}:${assignment.worker_service_id}`;
    edges.push({
      id,
      source: `lane:${assignment.lane_id}`,
      target,
      type: 'studio',
      data: {
        kind: 'lane_worker',
        animated: live !== undefined && live.reachable && live.tasks > 0,
        selected: id === selectedEdgeId,
      },
    });
  }
  for (const lane of graph.lanes) {
    if (lane.spillover_lane_id === null) continue;
    const id = `spillover:${lane.id}`;
    edges.push({
      id,
      source: `lane:${lane.id}`,
      target: `lane:${lane.spillover_lane_id}`,
      type: 'studio',
      data: { kind: 'spillover', animated: false, selected: id === selectedEdgeId },
    });
  }
  return edges;
}
