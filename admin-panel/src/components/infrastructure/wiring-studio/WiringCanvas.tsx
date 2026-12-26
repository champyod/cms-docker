'use client';

import { useCallback, useEffect, useMemo } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
} from '@xyflow/react';

import type { BackboneGraph, NodePosition, WorkerNodeView } from '@/lib/api/contracts';
import { useTheme } from '@/hooks/useTheme';
import {
  buildFlowEdges,
  buildFlowNodes,
  type StudioFlowNode,
} from './flow-elements';
import { StudioEdge } from './StudioEdge';
import { StudioNodeCard } from './StudioNodeCard';

const nodeTypes = { studio: StudioNodeCard };
const edgeTypes = { studio: StudioEdge };

export interface WiringCanvasProps {
  readonly graph: BackboneGraph;
  readonly positions: Record<string, NodePosition>;
  readonly liveByServiceId: Record<number, WorkerNodeView>;
  readonly selectedNodeId: string | null;
  readonly selectedEdgeId: string | null;
  readonly canEdit: boolean;
  readonly onSelectNode: (id: string) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onClearSelection: () => void;
  readonly onMoveNode: (id: string, position: { x: number; y: number }) => void;
  readonly onConnectNodes: (sourceId: string, targetId: string) => void;
}

function CanvasInner({
  graph,
  positions,
  liveByServiceId,
  selectedNodeId,
  selectedEdgeId,
  canEdit,
  onSelectNode,
  onSelectEdge,
  onClearSelection,
  onMoveNode,
  onConnectNodes,
}: WiringCanvasProps): React.JSX.Element {
  // Why the directive is scoped to this leaf: React Flow's store reconciles node positions outside
  // React's memoization, so the compiler must not memoize this component's props into stale nodes.
  "use no memo";
  const flow = useReactFlow();
  const { theme } = useTheme();
  const nodes = useMemo(
    () => buildFlowNodes(graph, positions, liveByServiceId, selectedNodeId),
    [graph, positions, liveByServiceId, selectedNodeId],
  );
  const edges = useMemo(
    () => buildFlowEdges(graph, liveByServiceId, selectedEdgeId),
    [graph, liveByServiceId, selectedEdgeId],
  );

  useEffect(() => {
    flow.setNodes(nodes);
  }, [flow, nodes]);
  useEffect(() => {
    flow.setEdges(edges);
  }, [flow, edges]);

  const handleDragStop = useCallback(
    (_event: unknown, node: StudioFlowNode): void => {
      onMoveNode(node.id, node.position);
    },
    [onMoveNode],
  );
  const handleConnect = useCallback(
    (connection: Connection): void => {
      if (connection.source !== null && connection.target !== null) {
        onConnectNodes(connection.source, connection.target);
      }
    },
    [onConnectNodes],
  );

  return (
    <div className="studio-canvas">
      <ReactFlow
        defaultNodes={nodes}
        defaultEdges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        colorMode={theme === 'dark' ? 'dark' : 'light'}
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.2}
        maxZoom={1.6}
        nodesDraggable={canEdit}
        nodesConnectable={canEdit}
        elementsSelectable
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_event, node): void => onSelectNode(node.id)}
        onEdgeClick={(_event, edge): void => onSelectEdge(edge.id)}
        onPaneClick={onClearSelection}
        onNodeDragStop={handleDragStop}
        onConnect={handleConnect}
      >
        <Background gap={20} size={1} />
        <MiniMap pannable zoomable />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export function WiringCanvas(props: WiringCanvasProps): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
