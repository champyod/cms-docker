import { describe, expect, it } from 'vitest';

import type { BackboneGraph, ServiceRecord, WorkerNodeView } from '@/lib/api/contracts';
import { buildFlowEdges, buildFlowNodes, matchWorkerLive } from '@/components/infrastructure/wiring-studio/flow-elements';
import {
  addEntity,
  connectNodes,
  removeEdge,
  removeNode,
} from '@/components/infrastructure/wiring-studio/mutations';

function service(id: number, name: string, role: ServiceRecord['role'], overrides: Partial<ServiceRecord> = {}): ServiceRecord {
  return {
    id,
    name,
    role,
    shard: 0,
    host: `cms-${name}`,
    http_port: 25000 + id,
    rpc_port: null,
    db_profile: 'default',
    contest_id: null,
    enabled: true,
    image: 'cms/test',
    pull_policy: 'missing',
    ...overrides,
  };
}

function graph(): BackboneGraph {
  return {
    services: [
      service(1, 'web-1', 'ContestWebServer'),
      service(2, 'eval-1', 'EvaluationService', { http_port: null, rpc_port: 25001 }),
      service(3, 'worker-0', 'Worker', { host: 'cms-worker-0', http_port: 26000 }),
      service(4, 'proxy-1', 'ProxyService', { contest_id: 3 }),
    ],
    wirings: [{ id: 1, from_service_id: 2, to_service_id: 4, relation: 'relay', enabled: true }],
    exposures: [{ id: 1, service_id: 1, hostname: 'contest.example.com', path: '/', tls: true, tailnet: null }],
    lanes: [
      { id: 1, name: 'contest-3 default', default_for_contest_id: 3, spillover_lane_id: 2, max_concurrency: 2, enabled: true },
      { id: 2, name: 'overflow', default_for_contest_id: null, spillover_lane_id: null, max_concurrency: null, enabled: true },
    ],
    laneWorkers: [{ lane_id: 1, worker_service_id: 3 }],
    laneRules: [{ id: 1, lane_id: 1, scope: 'default', submission_id: null, user_id: null, team_id: null, task_id: null, contest_id: null, priority: 1, enabled: true }],
    positions: {},
  };
}

function liveWorker(): WorkerNodeView {
  return {
    id: 'worker-0',
    host: 'cms-worker-0',
    port: 26000,
    shard: 0,
    endpoint: 'cms-worker-0:26000',
    connection: 'connected',
    state: 'running',
    health: 'ok',
    activity: 'evaluating',
    reachable: true,
    tasks: 2,
    load: 0.5,
    lagging: false,
    contest: 3,
    uptime: '2h',
    restarts: 0,
    lastLog: 'ready',
  };
}

describe('the Wiring Studio flow elements', () => {
  it('pairs worker services with live worker readings and annotates lane nodes', () => {
    const live = matchWorkerLive(graph(), [liveWorker()]);
    expect(live[3].id).toBe('worker-0');

    const positions = { 'service:1': { x: 288, y: 10 } };
    const nodes = buildFlowNodes(graph(), positions, live, 'lane:1');
    const serviceNode = nodes.find((node) => node.id === 'service:1');
    expect(serviceNode?.position).toEqual({ x: 288, y: 10 });
    const laneNode = nodes.find((node) => node.id === 'lane:1');
    expect(laneNode?.data.ruleCount).toBe(1);
    expect(laneNode?.data.workerCount).toBe(1);
    expect(laneNode?.data.selected).toBe(true);
    const workerNode = nodes.find((node) => node.id === 'worker:3');
    expect(workerNode?.data.live?.id).toBe('worker-0');
  });

  it('builds exposure, wiring, lane-worker and spillover edges with the right kinds', () => {
    const live = matchWorkerLive(graph(), [liveWorker()]);
    const edges = buildFlowEdges(graph(), live, 'wiring:1');
    const byId = new Map(edges.map((edge) => [edge.id, edge]));
    expect(byId.get('exposure:1')).toMatchObject({
      source: 'exposure:1',
      target: 'service:1',
      data: { kind: 'exposure', selected: false },
    });
    expect(byId.get('wiring:1')).toMatchObject({
      source: 'service:2',
      target: 'service:4',
      data: { kind: 'wiring', selected: true, label: 'relay' },
    });
    expect(byId.get('lane_worker:1:3')).toMatchObject({
      source: 'lane:1',
      target: 'worker:3',
      data: { kind: 'lane_worker', animated: true },
    });
    expect(byId.get('spillover:1')).toMatchObject({
      source: 'lane:1',
      target: 'lane:2',
      data: { kind: 'spillover' },
    });
  });
});

describe('the Wiring Studio draft mutations', () => {
  it('adds default entities and refuses additions with missing prerequisites', () => {
    const base = graph();
    const addedService = addEntity(base, 'service');
    expect(addedService.nodeId).toBe('service:-1');
    expect(addedService.graph.services).toHaveLength(5);

    const addedWiring = addEntity(base, 'wiring');
    expect(addedWiring.edgeId).toBe('wiring:-1');
    expect(addedWiring.graph.wirings.at(-1)).toMatchObject({ from_service_id: 1, to_service_id: 2 });

    const empty = { ...base, services: [service(3, 'worker-0', 'Worker')], wirings: [] };
    expect(addEntity(empty, 'exposure').graph).toBe(empty);
    expect(addEntity(empty, 'wiring').graph).toBe(empty);
  });

  it('removes nodes and their touching edges, and removes single edges', () => {
    const withoutService = removeNode(graph(), 'service:1');
    expect(withoutService.services.map((row) => row.id)).not.toContain(1);
    expect(withoutService.exposures).toEqual([]);

    const withoutLane = removeNode(graph(), 'lane:1');
    expect(withoutLane.lanes.map((row) => row.id)).toEqual([2]);
    expect(withoutLane.laneWorkers).toEqual([]);
    expect(withoutLane.laneRules).toEqual([]);

    expect(removeEdge(graph(), 'wiring:1').wirings).toEqual([]);
    expect(removeEdge(graph(), 'exposure:1').exposures).toEqual([]);
    expect(removeEdge(graph(), 'lane_worker:1:3').laneWorkers).toEqual([]);
    expect(removeEdge(graph(), 'spillover:1').lanes.find((lane) => lane.id === 1)?.spillover_lane_id).toBeNull();
  });

  it('connects lane to worker and service to service, ignoring invalid pairs and duplicates', () => {
    const base = graph();
    expect(connectNodes(base, 'lane:1', 'worker:3')).toBe(base);

    const noWorker = { ...base, laneWorkers: [] };
    const assigned = connectNodes(noWorker, 'lane:1', 'worker:3');
    expect(assigned.laneWorkers).toEqual([{ lane_id: 1, worker_service_id: 3 }]);

    const wired = connectNodes(base, 'service:1', 'service:2');
    expect(wired.wirings.at(-1)).toMatchObject({ from_service_id: 1, to_service_id: 2, relation: 'call' });
    expect(connectNodes(base, 'lane:1', 'service:1')).toBe(base);
    expect(connectNodes(base, 'worker:3', 'service:1')).toBe(base);
  });
});
