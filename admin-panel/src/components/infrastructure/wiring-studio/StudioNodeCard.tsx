'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';

import type { StudioFlowNode } from './flow-elements';
import { STUDIO_TIERS, type StudioTier } from './model';

const TIER_INDEX: Record<StudioTier, string> = {
  exposure: '01',
  service: '02',
  lane: '03',
  worker: '04',
};

const TIER_ORDER: Record<StudioTier, number> = Object.fromEntries(
  STUDIO_TIERS.map((tier, index) => [tier, index]),
) as Record<StudioTier, number>;

export function StudioNodeCard({ data }: NodeProps<StudioFlowNode>): React.JSX.Element {
  const { node, live, ruleCount, workerCount, selected } = data;
  const hasTarget = TIER_ORDER[node.tier] > 0;
  const hasSource = node.tier !== 'worker';
  return (
    <div
      className="studio-node"
      data-tier={node.tier}
      data-selected={selected ? 'true' : 'false'}
      data-enabled={node.enabled ? 'true' : 'false'}
      aria-label={`${node.tier} ${node.label}`}
    >
      {hasTarget && <Handle type="target" position={Position.Left} className="studio-handle" />}
      <div className="studio-node-head">
        <span className="studio-node-tier">
          {TIER_INDEX[node.tier]} {node.tier}
        </span>
        {!node.enabled && <span className="studio-node-off">off</span>}
      </div>
      <p className="studio-node-label">{node.label}</p>
      <p className="studio-node-sub">{node.sublabel}</p>
      {live !== undefined && (
        <p className="studio-node-live" data-online={live.reachable ? 'true' : 'false'}>
          {live.connection}, {live.tasks} tasks, {live.health}
        </p>
      )}
      {node.tier === 'lane' && (
        <p className="studio-node-meta">
          {ruleCount} rules, {workerCount} workers
        </p>
      )}
      {hasSource && <Handle type="source" position={Position.Right} className="studio-handle" />}
    </div>
  );
}
