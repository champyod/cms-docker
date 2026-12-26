'use client';

import { motion, useReducedMotion } from 'motion/react';

import { Button } from '@/components/core/Button';
import type { BackboneGraph } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import { EdgeInspector } from './EdgeInspector';
import { LaneInspector } from './LaneInspector';
import { parseStudioNodeId } from './model';
import { ExposureEditor, ServiceEditor } from './NodeEditors';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];

interface ContestOption {
  readonly id: number;
  readonly name: string;
}

export interface WiringInspectorProps {
  readonly graph: BackboneGraph;
  readonly copy: StudioCopy;
  readonly contests: readonly ContestOption[];
  readonly selectedNodeId: string | null;
  readonly selectedEdgeId: string | null;
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onSelectNode: (id: string | null) => void;
  readonly onRemoveNode: (id: string) => void;
  readonly onRemoveEdge: (id: string) => void;
  readonly onClose: () => void;
}

function NodeBody({
  graph,
  selectedNodeId,
  copy,
  contests,
  canEdit,
  onEdit,
  onSelectNode,
  onRemoveNode,
}: Omit<WiringInspectorProps, 'selectedEdgeId' | 'onRemoveEdge' | 'onClose'>): React.JSX.Element {
  const parsedNode = selectedNodeId === null ? null : parseStudioNodeId(selectedNodeId);
  if (selectedNodeId === null || parsedNode === null) {
    return <p className="text-sm text-muted-foreground">{copy.selectHint}</p>;
  }
  if (parsedNode.tier === 'exposure') {
    const exposure = graph.exposures.find((row) => row.id === parsedNode.id);
    return exposure === undefined
      ? <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
      : (
        <ExposureEditor
          graph={graph}
          exposure={exposure}
          nodeId={selectedNodeId}
          copy={copy}
          canEdit={canEdit}
          onEdit={onEdit}
          onRemoveNode={onRemoveNode}
        />
      );
  }
  if (parsedNode.tier === 'lane') {
    const lane = graph.lanes.find((row) => row.id === parsedNode.id);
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
  const service = graph.services.find((row) => row.id === parsedNode.id);
  return service === undefined
    ? <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
    : (
      <ServiceEditor
        service={service}
        nodeId={selectedNodeId}
        copy={copy}
        contests={contests}
        canEdit={canEdit}
        onEdit={onEdit}
        onSelectNode={onSelectNode}
        onRemoveNode={onRemoveNode}
      />
    );
}

export function WiringInspector({
  graph,
  copy,
  contests,
  selectedNodeId,
  selectedEdgeId,
  canEdit,
  onEdit,
  onSelectNode,
  onRemoveNode,
  onRemoveEdge,
  onClose,
}: WiringInspectorProps): React.JSX.Element {
  const reduceMotion = useReducedMotion();

  return (
    <motion.aside
      className="wiring-inspector"
      aria-label={copy.inspector}
      initial={reduceMotion === true ? { opacity: 1 } : { opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={reduceMotion === true ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 32 }}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">{copy.inspector}</h2>
        <Button size="sm" variant="secondary" onClick={onClose}>{copy.close}</Button>
      </div>
      {selectedNodeId !== null ? (
        <NodeBody
          graph={graph}
          selectedNodeId={selectedNodeId}
          copy={copy}
          contests={contests}
          canEdit={canEdit}
          onEdit={onEdit}
          onSelectNode={onSelectNode}
          onRemoveNode={onRemoveNode}
        />
      ) : selectedEdgeId !== null ? (
        <EdgeInspector
          graph={graph}
          edgeId={selectedEdgeId}
          copy={copy}
          contests={contests}
          canEdit={canEdit}
          onEdit={onEdit}
          onRemoveNode={onRemoveNode}
          onRemoveEdge={onRemoveEdge}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{copy.selectHint}</p>
      )}
    </motion.aside>
  );
}
