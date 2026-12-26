'use client';

import { Button } from '@/components/core/Button';
import type { BackboneGraph, WiringRecord } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import { CommitCheckbox, CommitSelectField, CommitTextField } from './inspector-fields';
import { LaneInspector } from './LaneInspector';
import { ExposureEditor } from './NodeEditors';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];

interface ContestOption {
  readonly id: number;
  readonly name: string;
}

export interface EdgeInspectorProps {
  readonly graph: BackboneGraph;
  readonly edgeId: string;
  readonly copy: StudioCopy;
  readonly contests: readonly ContestOption[];
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onRemoveNode: (id: string) => void;
  readonly onRemoveEdge: (id: string) => void;
}

interface WiringEditorProps {
  readonly graph: BackboneGraph;
  readonly wiring: WiringRecord;
  readonly edgeId: string;
  readonly copy: StudioCopy;
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onRemoveEdge: (id: string) => void;
}

function WiringEditor({
  graph,
  wiring,
  edgeId,
  copy,
  canEdit,
  onEdit,
  onRemoveEdge,
}: WiringEditorProps): React.JSX.Element {
  const update = (patch: Partial<WiringRecord>): void => {
    onEdit((draft) => ({
      ...draft,
      wirings: draft.wirings.map((row) => (row.id === wiring.id ? { ...row, ...patch } : row)),
    }));
  };
  const options = graph.services.map((service) => ({ value: String(service.id), label: service.name }));
  return (
    <div className="flex flex-col gap-4">
      <CommitSelectField
        label={copy.fields.from}
        value={String(wiring.from_service_id)}
        disabled={!canEdit}
        options={options}
        onCommit={(value): void => update({ from_service_id: Number(value) })}
      />
      <CommitSelectField
        label={copy.fields.to}
        value={String(wiring.to_service_id)}
        disabled={!canEdit}
        options={options}
        onCommit={(value): void => update({ to_service_id: Number(value) })}
      />
      <CommitTextField label={copy.fields.relation} value={wiring.relation} disabled={!canEdit} onCommit={(value): void => update({ relation: value })} />
      <CommitCheckbox label={copy.fields.enabled} checked={wiring.enabled} disabled={!canEdit} onCommit={(checked): void => update({ enabled: checked })} />
      {canEdit && (
        <Button variant="danger" size="sm" onClick={(): void => onRemoveEdge(edgeId)}>
          {copy.remove}
        </Button>
      )}
    </div>
  );
}

export function EdgeInspector({
  graph,
  edgeId,
  copy,
  contests,
  canEdit,
  onEdit,
  onRemoveNode,
  onRemoveEdge,
}: EdgeInspectorProps): React.JSX.Element {
  const [prefix, first, second] = edgeId.split(':');
  const firstId = Number.parseInt(first ?? '', 10);
  const secondId = Number.parseInt(second ?? '', 10);

  if (prefix === 'exposure') {
    const exposure = graph.exposures.find((row) => row.id === firstId);
    return exposure === undefined
      ? <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
      : (
        <ExposureEditor
          graph={graph}
          exposure={exposure}
          nodeId={`exposure:${exposure.id}`}
          copy={copy}
          canEdit={canEdit}
          onEdit={onEdit}
          onRemoveNode={onRemoveNode}
        />
      );
  }
  if (prefix === 'wiring') {
    const wiring = graph.wirings.find((row) => row.id === firstId);
    return wiring === undefined
      ? <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
      : (
        <WiringEditor
          graph={graph}
          wiring={wiring}
          edgeId={edgeId}
          copy={copy}
          canEdit={canEdit}
          onEdit={onEdit}
          onRemoveEdge={onRemoveEdge}
        />
      );
  }
  if (prefix === 'lane_worker') {
    const lane = graph.lanes.find((row) => row.id === firstId);
    const worker = graph.services.find((row) => row.id === secondId);
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-foreground">
          {lane?.name ?? `#${firstId}`} {'->'} {worker?.name ?? `#${secondId}`}
        </p>
        {canEdit && (
          <Button variant="danger" size="sm" onClick={(): void => onRemoveEdge(edgeId)}>
            {copy.remove}
          </Button>
        )}
      </div>
    );
  }
  if (prefix === 'spillover') {
    const lane = graph.lanes.find((row) => row.id === firstId);
    return lane === undefined
      ? <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
      : (
        <LaneInspector
          graph={graph}
          lane={lane}
          copy={copy}
          contests={contests}
          canEdit={canEdit}
          onEdit={onEdit}
          onRemoveLane={(laneId): void => onRemoveNode(`lane:${laneId}`)}
        />
      );
  }
  return <p className="text-sm text-muted-foreground">{copy.selectHint}</p>;
}
