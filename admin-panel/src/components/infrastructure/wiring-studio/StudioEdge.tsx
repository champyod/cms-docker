'use client';

import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

import type { StudioFlowEdge } from './flow-elements';

export function StudioEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<StudioFlowEdge>): React.JSX.Element {
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const kind = data?.kind ?? 'wiring';
  return (
    <g className="studio-edge" data-kind={kind} data-selected={data?.selected === true ? 'true' : 'false'}>
      <BaseEdge id={id} path={path} className="studio-edge-base" />
      {data?.animated === true && <path d={path} className="studio-edge-flow" fill="none" />}
    </g>
  );
}
