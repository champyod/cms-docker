'use client';

import { useMemo } from 'react';

import { Button } from '@/components/core/Button';
import { InlineAlert } from '@/components/core/InlineAlert';
import { ResumeConfirmBar } from '@/components/core/ResumeConfirmBar';
import { Tabs } from '@/components/core/Tabs';
import { useDictionary } from '@/hooks/useDictionary';
import { useHydrated } from '@/hooks/useHydrated';
import type { BackboneGraph } from '@/lib/api/contracts';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { DryRunPanel } from './DryRunPanel';
import { validateBackboneGraph } from './invariants';
import { useWiringStudio } from './useWiringStudio';
import { WiringCanvas } from './WiringCanvas';
import { WiringInspector } from './WiringInspector';
import { WiringTableView } from './WiringTableView';

export interface WiringStudioProps {
  readonly initialGraph: BackboneGraph;
  readonly contests: readonly { readonly id: number; readonly name: string }[];
  readonly permissionKeys: readonly string[];
  readonly route: string;
}

export function WiringStudio(props: WiringStudioProps): React.JSX.Element {
  const hydrated = useHydrated();
  return <WiringStudioSurface key={hydrated ? 'hydrated' : 'ssr'} {...props} allowRestore={hydrated} />;
}

function WiringStudioSurface({
  initialGraph,
  contests,
  permissionKeys,
  route,
  allowRestore,
}: WiringStudioProps & { readonly allowRestore: boolean }): React.JSX.Element {
  const copy = useDictionary().infrastructure.services.studio;
  const canEdit = hasEffectivePermission(new Set(permissionKeys), 'container:control');
  const studio = useWiringStudio(initialGraph, route, allowRestore);
  const validation = useMemo(() => validateBackboneGraph(studio.state.draft), [studio.state.draft]);
  const draftServices = studio.state.draft.services;
  const hasService = draftServices.some((service) => service.role !== 'Worker');
  const hasWiringPair = draftServices.filter((service) => service.role !== 'Worker').length >= 2;
  const chain = !canEdit;

  return (
    <div className="flex flex-col gap-4">
      {studio.pendingApply !== null && (
        <ResumeConfirmBar
          title={copy.resumeTitle}
          description={copy.resumeDescription}
          confirmLabel={copy.resumeConfirm}
          discardLabel={copy.resumeDiscard}
          onConfirm={(): void => { void studio.resumeApply(); }}
          onDiscard={studio.discardPending}
          busy={studio.busy !== null}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          items={[
            { id: 'canvas', label: copy.canvasView },
            { id: 'table', label: copy.tableView },
          ]}
          activeId={studio.view}
          ariaLabel={copy.viewLabel}
          onSelect={(id): void => studio.setView(id as 'canvas' | 'table')}
        />
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={chain || !hasService} onClick={(): void => studio.add('exposure')}>
            {copy.addExposure}
          </Button>
          <Button size="sm" variant="secondary" disabled={chain} onClick={(): void => studio.add('service')}>
            {copy.addService}
          </Button>
          <Button size="sm" variant="secondary" disabled={chain} onClick={(): void => studio.add('lane')}>
            {copy.addLane}
          </Button>
          <Button size="sm" variant="secondary" disabled={chain} onClick={(): void => studio.add('worker')}>
            {copy.addWorker}
          </Button>
          <Button size="sm" variant="secondary" disabled={chain || !hasWiringPair} onClick={(): void => studio.add('wiring')}>
            {copy.addWiring}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={chain || studio.state.past.length === 0}
            onClick={studio.undo}
          >
            {copy.undo}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={chain || studio.state.future.length === 0}
            onClick={studio.redo}
          >
            {copy.redo}
          </Button>
          <Button size="sm" variant="secondary" disabled={chain || !studio.dirty} onClick={studio.discard}>
            {copy.discard}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={studio.busy === 'dry-run'}
            disabled={chain || studio.busy !== null}
            onClick={(): void => { void studio.runDryRun(); }}
          >
            {copy.dryRun}
          </Button>
          <Button
            size="sm"
            loading={studio.busy === 'apply'}
            disabled={chain || studio.busy !== null || studio.dryRun === null || !studio.dryRun.ok}
            onClick={(): void => { void studio.apply(); }}
          >
            {copy.apply}
          </Button>
        </div>
      </div>

      {studio.dryRun === null && studio.dryRunError === null && (
        <p className="text-xs text-muted-foreground">{copy.applyHint}</p>
      )}

      {studio.restoredNotice && (
        <InlineAlert
          tone="info"
          actions={
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={studio.discard}>{copy.discardDraft}</Button>
              <Button size="sm" variant="ghost" onClick={studio.dismissRestored}>{copy.close}</Button>
            </div>
          }
        >
          {copy.restored}
        </InlineAlert>
      )}

      {studio.feedback !== null && (
        <InlineAlert
          tone={studio.feedback.tone === 'info' ? 'success' : 'destructive'}
          title={studio.feedback.tone === 'info' ? copy.applied : copy.applyFailed}
        >
          {studio.feedback.message}
        </InlineAlert>
      )}

      <DryRunPanel result={studio.dryRun} error={studio.dryRunError} copy={copy} />

      {validation.errors.length > 0 && (
        <InlineAlert tone="warning" title={`${copy.blocked}: ${validation.errors.length}`}>
          <ul className="list-disc pl-4">
            {validation.errors.slice(0, 6).map((problem, index) => (
              <li key={`${index}:${problem.message}`}>{problem.message}</li>
            ))}
          </ul>
        </InlineAlert>
      )}

      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <div className="min-w-0 flex-1">
          {studio.view === 'canvas' ? (
            <WiringCanvas
              graph={studio.state.draft}
              positions={studio.positions}
              liveByServiceId={studio.liveByServiceId}
              selectedNodeId={studio.selectedNodeId}
              selectedEdgeId={studio.selectedEdgeId}
              canEdit={canEdit}
              onSelectNode={studio.selectNode}
              onSelectEdge={studio.selectEdge}
              onClearSelection={studio.clearSelection}
              onMoveNode={studio.moveNode}
              onConnectNodes={studio.connect}
            />
          ) : (
            <WiringTableView
              graph={studio.state.draft}
              copy={copy}
              liveByServiceId={studio.liveByServiceId}
              canEdit={canEdit}
              onSelectNode={studio.selectNode}
              onSelectEdge={studio.selectEdge}
              onEdit={studio.edit}
            />
          )}
        </div>

        {(studio.selectedNodeId !== null || studio.selectedEdgeId !== null) && (
          <WiringInspector
            graph={studio.state.draft}
            copy={copy}
            contests={contests}
            selectedNodeId={studio.selectedNodeId}
            selectedEdgeId={studio.selectedEdgeId}
            canEdit={canEdit}
            onEdit={studio.edit}
            onSelectNode={studio.selectNode}
            onRemoveNode={studio.removeSelectedNode}
            onRemoveEdge={studio.removeSelectedEdge}
            onClose={studio.clearSelection}
          />
        )}
      </div>
    </div>
  );
}
