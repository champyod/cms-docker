import { describe, expect, it } from 'vitest';

import type { BackboneGraph, LaneRecord, LaneRule, ServiceRecord, WiringRecord } from '@/lib/api/contracts';
import { createDraftState, backboneDraftReducer, isDraftDirty } from '@/components/infrastructure/wiring-studio/draft';
import {
  autoLayoutPositions,
  resolveStudioLayout,
  STUDIO_COLUMN_GAP,
  STUDIO_NODE_WIDTH,
} from '@/components/infrastructure/wiring-studio/layout';
import { parseStudioNodeId, studioNodes } from '@/components/infrastructure/wiring-studio/model';
import { validateBackboneGraph } from '@/components/infrastructure/wiring-studio/invariants';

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

function lane(id: number, name: string, overrides: Partial<LaneRecord> = {}): LaneRecord {
  return {
    id,
    name,
    default_for_contest_id: null,
    spillover_lane_id: null,
    max_concurrency: null,
    enabled: true,
    ...overrides,
  };
}

function rule(id: number, laneId: number, overrides: Partial<LaneRule> = {}): LaneRule {
  return {
    id,
    lane_id: laneId,
    scope: 'default',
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

function baseGraph(): BackboneGraph {
  return {
    services: [
      service(1, 'web-1', 'ContestWebServer'),
      service(2, 'eval-1', 'EvaluationService', { http_port: null, rpc_port: 25001 }),
      service(3, 'worker-0', 'Worker', { http_port: 26000 }),
      service(4, 'proxy-1', 'ProxyService', { contest_id: 3 }),
    ],
    wirings: [{ id: 1, from_service_id: 2, to_service_id: 4, relation: 'relay', enabled: true }],
    exposures: [{ id: 1, service_id: 1, hostname: 'contest.example.com', path: '/', tls: true, tailnet: null }],
    lanes: [lane(1, 'contest-3 default', { default_for_contest_id: 3, max_concurrency: 2 })],
    laneWorkers: [{ lane_id: 1, worker_service_id: 3 }],
    laneRules: [rule(1, 1)],
    positions: {},
  };
}

function wiring(id: number, from: number, to: number): WiringRecord {
  return { id, from_service_id: from, to_service_id: to, relation: 'call', enabled: true };
}

describe('the Wiring Studio graph invariants', () => {
  it('accepts a valid backbone graph without errors or warnings', () => {
    const result = validateBackboneGraph(baseGraph());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('refuses a direct EvaluationService to Worker wire and reports wiring cycles', () => {
    const graph = baseGraph();
    graph.wirings.push(wiring(2, 2, 3));
    expect(validateBackboneGraph(graph).errors.map((problem) => problem.message)).toContain(
      'direct eval-1 -> worker-0 wire refused: workers are reached through a lane, never directly',
    );

    const cyclic = baseGraph();
    cyclic.wirings.push(wiring(3, 4, 2));

    expect(validateBackboneGraph(cyclic).errors.map((problem) => problem.message).join('\n')).toContain(
      'service wiring cycle',
    );
  });

  it('refuses duplicate hostname and path routes and dangling exposure services', () => {
    const graph = baseGraph();
    graph.exposures.push({ id: 2, service_id: 1, hostname: 'CONTEST.example.com', path: '/', tls: false, tailnet: null });
    expect(validateBackboneGraph(graph).errors.map((problem) => problem.message)).toContain(
      'exposures #1 and #2 claim the same route contest.example.com/',
    );

    const dangling = baseGraph();
    dangling.exposures.push({ id: 3, service_id: 99, hostname: 'x.example.com', path: '/x', tls: false, tailnet: null });
    expect(validateBackboneGraph(dangling).errors.map((problem) => problem.message).join('\n')).toContain(
      'exposure #3 names service 99, which does not exist',
    );
  });

  it('checks lane workers, spillover cycles, default lanes and rule selectors', () => {
    const nonWorker = baseGraph();
    nonWorker.laneWorkers = [{ lane_id: 1, worker_service_id: 1 }];
    expect(validateBackboneGraph(nonWorker).errors.map((problem) => problem.message).join('\n')).toContain(
      'assigns web-1, which is not a Worker service',
    );

    const spillover = baseGraph();
    spillover.lanes = [lane(1, 'one', { spillover_lane_id: 2 }), lane(2, 'two', { spillover_lane_id: 1 })];
    spillover.laneWorkers = [];
    spillover.laneRules = [];
    expect(validateBackboneGraph(spillover).errors.map((problem) => problem.message).join('\n')).toContain(
      'lane spillover cycle',
    );

    const defaults = baseGraph();
    defaults.lanes.push(lane(2, 'second default', { default_for_contest_id: 3 }));
    expect(validateBackboneGraph(defaults).errors.map((problem) => problem.message).join('\n')).toContain(
      'both claim to be the default for contest 3',
    );

    const rules = baseGraph();
    rules.laneRules = [
      rule(1, 1, { scope: 'user_contest', user_id: 7 }),
      rule(2, 1, { scope: 'task', task_id: 9 }),
      rule(3, 1, { scope: 'default' }),
    ];
    const messages = validateBackboneGraph(rules).errors.map((problem) => problem.message).join('\n');
    expect(messages).toContain('rule 1 (user_contest) is missing contest_id');
    expect(messages).not.toContain('rule 2');
    expect(messages).not.toContain('rule 3');
  });

  it('warns about lanes without workers and positions for unknown nodes', () => {
    const graph = baseGraph();
    graph.laneWorkers = [];
    graph.positions = { 'service:99': { x: 1, y: 2 } };
    const warnings = validateBackboneGraph(graph).warnings.map((problem) => problem.message);
    expect(warnings).toContain('lane contest-3 default is enabled but has no worker assigned');
    expect(warnings).toContain('saved position names unknown node service:99');
  });
});

describe('the 4-tier studio layout', () => {
  it('places exposures, services, lanes and workers in left-to-right columns', () => {
    const graph = baseGraph();
    const positions = autoLayoutPositions(graph);
    const step = STUDIO_NODE_WIDTH + STUDIO_COLUMN_GAP;
    expect(positions['exposure:1'].x).toBe(0);
    expect(positions['service:1'].x).toBe(step);
    expect(positions['service:2'].x).toBe(step);
    expect(positions['lane:1'].x).toBe(step * 2);
    expect(positions['worker:3'].x).toBe(step * 3);
    for (const position of Object.values(positions)) {
      expect(Number.isFinite(position.x)).toBe(true);
      expect(Number.isFinite(position.y)).toBe(true);
    }
    expect(autoLayoutPositions(graph)).toEqual(positions);
  });

  it('maps node ids to tiers and keeps saved positions over the auto layout', () => {
    const graph = baseGraph();
    expect(parseStudioNodeId('worker:3')).toEqual({ tier: 'worker', id: 3 });
    expect(parseStudioNodeId('unknown:3')).toBeNull();
    expect(studioNodes(graph).map((node) => `${node.tier}:${node.entityId}`)).toEqual([
      'exposure:1',
      'service:1',
      'service:2',
      'service:4',
      'lane:1',
      'worker:3',
    ]);

    graph.positions = { 'service:1': { x: 10, y: 20 }, 'service:99': { x: 1, y: 2 } };
    const resolved = resolveStudioLayout(graph);
    expect(resolved['service:1']).toEqual({ x: 10, y: 20 });
    expect(resolved['service:99']).toBeUndefined();
    expect(resolved['exposure:1']).toEqual(autoLayoutPositions(graph)['exposure:1']);
  });
});

describe('the studio draft reducer', () => {
  it('records edits, ignores no-op edits, and undoes and redoes them', () => {
    const initial = createDraftState(baseGraph());
    expect(isDraftDirty(initial)).toBe(false);

    const edited = backboneDraftReducer(initial, {
      type: 'edit',
      mutate: (draft) => ({ ...draft, services: [...draft.services, service(5, 'web-2', 'ContestWebServer')] }),
    });
    expect(isDraftDirty(edited)).toBe(true);
    expect(edited.past).toHaveLength(1);
    expect(edited.draft.services).toHaveLength(5);

    const same = backboneDraftReducer(edited, { type: 'edit', mutate: (draft) => ({ ...draft }) });
    expect(same).toBe(edited);

    const undone = backboneDraftReducer(edited, { type: 'undo' });
    expect(undone.draft.services).toHaveLength(4);
    expect(undone.future).toHaveLength(1);
    expect(isDraftDirty(undone)).toBe(false);

    const redone = backboneDraftReducer(undone, { type: 'redo' });
    expect(redone.draft).toEqual(edited.draft);
    expect(redone.future).toHaveLength(0);
    expect(isDraftDirty(redone)).toBe(true);

    const discarded = backboneDraftReducer(edited, { type: 'discard' });
    expect(discarded.draft).toEqual(baseGraph());
    expect(isDraftDirty(discarded)).toBe(false);
  });

  it('caps the history stack', () => {
    let state = createDraftState(baseGraph());
    for (let index = 0; index < 55; index += 1) {
      state = backboneDraftReducer(state, {
        type: 'edit',
        mutate: (draft) => ({ ...draft, positions: { 'service:1': { x: index, y: 0 } } }),
      });
    }
    expect(state.past).toHaveLength(50);
  });
});
