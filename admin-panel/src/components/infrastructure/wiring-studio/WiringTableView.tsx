'use client';

import { useState } from 'react';

import { Card } from '@/components/core/Card';
import { Tabs } from '@/components/core/Tabs';
import type { BackboneGraph, WorkerNodeView } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import { removeEdge, removeNode } from './mutations';
import { StudioTable, type RowAction } from './table-primitives';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];
type SectionId = 'services' | 'wirings' | 'exposures' | 'lanes' | 'workers' | 'rules' | 'workerLane';

const SECTIONS: readonly SectionId[] = ['services', 'wirings', 'exposures', 'lanes', 'workers', 'rules', 'workerLane'];

interface WiringTableViewProps {
  readonly graph: BackboneGraph;
  readonly copy: StudioCopy;
  readonly liveByServiceId: Record<number, WorkerNodeView>;
  readonly canEdit: boolean;
  readonly onSelectNode: (id: string) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
}

export function WiringTableView({
  graph,
  copy,
  liveByServiceId,
  canEdit,
  onSelectNode,
  onSelectEdge,
  onEdit,
}: WiringTableViewProps): React.JSX.Element {
  const [section, setSection] = useState<SectionId>('services');
  const serviceName = (id: number): string =>
    graph.services.find((service) => service.id === id)?.name ?? `#${id}`;
  const laneName = (id: number): string => graph.lanes.find((lane) => lane.id === id)?.name ?? `#${id}`;
  const actions = (select: () => void, remove?: () => void): RowAction[] => [
    { label: copy.inspector, onClick: select },
    ...(remove === undefined ? [] : [{ label: copy.remove, onClick: remove }]),
  ];
  const removeEdgeRow = (edgeId: string): void => onEdit((draft) => removeEdge(draft, edgeId));

  let table: React.JSX.Element;
  if (section === 'services') {
    table = (
      <StudioTable
        headers={[copy.fields.name, copy.fields.role, copy.fields.host, copy.fields.httpPort, copy.fields.contest, copy.fields.enabled, '']}
        empty={copy.noChanges}
        rows={graph.services.filter((service) => service.role !== 'Worker').map((service) => ({
          key: String(service.id),
          cells: [
            service.name,
            service.role,
            service.host,
            service.http_port === null ? '—' : String(service.http_port),
            service.contest_id === null ? '—' : String(service.contest_id),
            service.enabled ? 'yes' : 'no',
          ],
          actions: actions(
            () => onSelectNode(`service:${service.id}`),
            canEdit ? () => onEdit((draft) => removeNode(draft, `service:${service.id}`)) : undefined,
          ),
        }))}
      />
    );
  } else if (section === 'workers') {
    table = (
      <StudioTable
        headers={[copy.fields.name, copy.fields.host, copy.fields.httpPort, copy.fields.enabled, copy.live.connected, '']}
        empty={copy.noChanges}
        rows={graph.services.filter((service) => service.role === 'Worker').map((service) => {
          const live = liveByServiceId[service.id];
          return {
            key: String(service.id),
            cells: [
              service.name,
              service.host,
              service.http_port === null ? '—' : String(service.http_port),
              service.enabled ? 'yes' : 'no',
              live === undefined ? copy.live.offline : live.connection,
            ],
            actions: actions(
              () => onSelectNode(`worker:${service.id}`),
              canEdit ? () => onEdit((draft) => removeNode(draft, `worker:${service.id}`)) : undefined,
            ),
          };
        })}
      />
    );
  } else if (section === 'wirings') {
    table = (
      <StudioTable
        headers={[copy.fields.from, copy.fields.relation, copy.fields.to, copy.fields.enabled, '']}
        empty={copy.noChanges}
        rows={graph.wirings.map((wiring) => ({
          key: String(wiring.id),
          cells: [
            serviceName(wiring.from_service_id),
            wiring.relation,
            serviceName(wiring.to_service_id),
            wiring.enabled ? 'yes' : 'no',
          ],
          actions: actions(
            () => onSelectEdge(`wiring:${wiring.id}`),
            canEdit ? () => removeEdgeRow(`wiring:${wiring.id}`) : undefined,
          ),
        }))}
      />
    );
  } else if (section === 'exposures') {
    table = (
      <StudioTable
        headers={[copy.fields.hostname, copy.fields.path, copy.fields.service, copy.fields.tls, '']}
        empty={copy.noChanges}
        rows={graph.exposures.map((exposure) => ({
          key: String(exposure.id),
          cells: [
            exposure.hostname === '' ? '—' : exposure.hostname,
            exposure.path,
            serviceName(exposure.service_id),
            exposure.tls ? 'yes' : 'no',
          ],
          actions: actions(
            () => onSelectNode(`exposure:${exposure.id}`),
            canEdit ? () => onEdit((draft) => removeNode(draft, `exposure:${exposure.id}`)) : undefined,
          ),
        }))}
      />
    );
  } else if (section === 'lanes') {
    table = (
      <StudioTable
        headers={[copy.fields.name, copy.lane.defaultFor, copy.lane.spillover, copy.lane.maxConcurrency, copy.fields.enabled, '']}
        empty={copy.noChanges}
        rows={graph.lanes.map((lane) => ({
          key: String(lane.id),
          cells: [
            lane.name,
            lane.default_for_contest_id === null ? '—' : String(lane.default_for_contest_id),
            lane.spillover_lane_id === null ? '—' : laneName(lane.spillover_lane_id),
            lane.max_concurrency === null ? '—' : String(lane.max_concurrency),
            lane.enabled ? 'yes' : 'no',
          ],
          actions: actions(
            () => onSelectNode(`lane:${lane.id}`),
            canEdit ? () => onEdit((draft) => removeNode(draft, `lane:${lane.id}`)) : undefined,
          ),
        }))}
      />
    );
  } else if (section === 'rules') {
    table = (
      <StudioTable
        headers={[copy.sections.lanes, copy.rule.scope, copy.rule.priority, copy.fields.enabled, '']}
        empty={copy.noChanges}
        rows={graph.laneRules.map((rule) => ({
          key: String(rule.id),
          cells: [
            laneName(rule.lane_id),
            copy.rule.scopes[rule.scope],
            String(rule.priority),
            rule.enabled ? 'yes' : 'no',
          ],
          actions: actions(
            () => onSelectNode(`lane:${rule.lane_id}`),
            canEdit ? () => onEdit((draft) => ({ ...draft, laneRules: draft.laneRules.filter((row) => row.id !== rule.id) })) : undefined,
          ),
        }))}
      />
    );
  } else {
    table = (
      <StudioTable
        headers={[copy.sections.lanes, copy.sections.workers, '']}
        empty={copy.noChanges}
        rows={graph.laneWorkers.map((assignment) => ({
          key: `${assignment.lane_id}:${assignment.worker_service_id}`,
          cells: [laneName(assignment.lane_id), serviceName(assignment.worker_service_id)],
          actions: actions(
            () => onSelectEdge(`lane_worker:${assignment.lane_id}:${assignment.worker_service_id}`),
            canEdit
              ? () => removeEdgeRow(`lane_worker:${assignment.lane_id}:${assignment.worker_service_id}`)
              : undefined,
          ),
        }))}
      />
    );
  }

  return (
    <Card className="flex flex-col gap-3">
      <Tabs
        items={SECTIONS.map((id) => ({ id, label: copy.sections[id] }))}
        activeId={section}
        ariaLabel={copy.viewLabel}
        onSelect={(id): void => setSection(id as SectionId)}
      />
      {table}
    </Card>
  );
}
