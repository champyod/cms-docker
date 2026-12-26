import { Graph, layout as dagreLayout } from '@dagrejs/dagre';

import type { BackboneGraph, NodePosition, ServiceRecord } from '@/lib/api/contracts';
import { STUDIO_TIERS, isWorkerService, studioNodes, type StudioTier } from './model';

export const STUDIO_NODE_WIDTH = 184;
export const STUDIO_NODE_HEIGHT = 64;
export const STUDIO_COLUMN_GAP = 104;
export const STUDIO_ROW_GAP = 20;

const PIN_WEIGHT = 1_000_000;
const ANCHOR_COUNT = STUDIO_TIERS.length + 1;

const TIER_INDEX = Object.fromEntries(
  STUDIO_TIERS.map((tier, index) => [tier, index]),
) as Record<StudioTier, number>;

function tierOfService(service: ServiceRecord): StudioTier {
  return isWorkerService(service) ? 'worker' : 'service';
}

function nodeIdFor(tier: StudioTier, id: number): string {
  if (tier === 'exposure') return `exposure:${id}`;
  if (tier === 'service') return `service:${id}`;
  if (tier === 'lane') return `lane:${id}`;
  return `worker:${id}`;
}

interface CrossTierEdge {
  readonly from: string;
  readonly to: string;
}

function forwardEdges(graph: BackboneGraph): CrossTierEdge[] {
  const serviceTiers = new Map(graph.services.map((service) => [service.id, tierOfService(service)]));
  const edges: CrossTierEdge[] = [];
  const add = (fromTier: StudioTier, fromId: number, toTier: StudioTier | undefined, toId: number): void => {
    if (toTier === undefined) return;
    if (TIER_INDEX[fromTier] >= TIER_INDEX[toTier]) return;
    edges.push({ from: nodeIdFor(fromTier, fromId), to: nodeIdFor(toTier, toId) });
  };

  for (const exposure of graph.exposures) {
    add('exposure', exposure.id, serviceTiers.get(exposure.service_id), exposure.service_id);
  }
  for (const wiring of graph.wirings) {
    add(
      serviceTiers.get(wiring.from_service_id) ?? 'service',
      wiring.from_service_id,
      serviceTiers.get(wiring.to_service_id),
      wiring.to_service_id,
    );
  }
  for (const assignment of graph.laneWorkers) {
    add('lane', assignment.lane_id, serviceTiers.get(assignment.worker_service_id), assignment.worker_service_id);
  }
  return edges;
}

/**
 * Lays the backbone out in four left-to-right tiers: exposures, services, lanes, workers.
 *
 * Why dagre is fed only forward edges and pinned by hidden anchors: the plan asks for a 4-tier
 * layout, and dagre's own ranker spreads same-tier service to service wires across extra ranks.
 * With anchors for each tier and only forward edges, dagre computes the vertical order of each
 * tier (minimising crossings) while the x coordinate comes straight from the tier.
 */
export function autoLayoutPositions(graph: BackboneGraph): Record<string, NodePosition> {
  const nodes = studioNodes(graph);
  const dagreGraph = new Graph();
  dagreGraph.setGraph({
    rankdir: 'LR',
    ranker: 'network-simplex',
    nodesep: STUDIO_ROW_GAP,
    ranksep: STUDIO_COLUMN_GAP,
  });
  dagreGraph.setDefaultEdgeLabel(() => ({}));

  const anchors = Array.from({ length: ANCHOR_COUNT }, (_, index) => `__tier_${index}`);
  for (const anchor of anchors) dagreGraph.setNode(anchor, { width: 0, height: 0 });
  for (let index = 0; index + 1 < anchors.length; index += 1) {
    dagreGraph.setEdge(anchors[index], anchors[index + 1], { minlen: 1, weight: PIN_WEIGHT });
  }
  for (const node of nodes) {
    dagreGraph.setNode(node.id, { width: STUDIO_NODE_WIDTH, height: STUDIO_NODE_HEIGHT });
    dagreGraph.setEdge(anchors[TIER_INDEX[node.tier]], node.id, { minlen: 1, weight: PIN_WEIGHT });
  }
  for (const edge of forwardEdges(graph)) {
    dagreGraph.setEdge(edge.from, edge.to, { minlen: 1 });
  }
  dagreLayout(dagreGraph);

  const positions: Record<string, NodePosition> = {};
  for (const tier of STUDIO_TIERS) {
    const tierIndex = TIER_INDEX[tier];
    const ordered = nodes
      .filter((node) => node.tier === tier)
      .map((node) => ({ node, y: dagreGraph.node(node.id)?.y ?? 0 }))
      .sort((left, right) => left.y - right.y || left.node.entityId - right.node.entityId);
    const total = ordered.length * STUDIO_NODE_HEIGHT + Math.max(0, ordered.length - 1) * STUDIO_ROW_GAP;
    const offset = -total / 2;
    ordered.forEach(({ node }, row) => {
      positions[node.id] = {
        x: tierIndex * (STUDIO_NODE_WIDTH + STUDIO_COLUMN_GAP),
        y: offset + row * (STUDIO_NODE_HEIGHT + STUDIO_ROW_GAP),
      };
    });
  }
  return positions;
}

export function resolveStudioLayout(graph: BackboneGraph): Record<string, NodePosition> {
  const auto = autoLayoutPositions(graph);
  const resolved: Record<string, NodePosition> = { ...auto };
  for (const node of studioNodes(graph)) {
    const saved = graph.positions[node.id];
    if (saved !== undefined) resolved[node.id] = saved;
  }
  return resolved;
}
