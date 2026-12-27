'use client';

import { useState } from 'react';
import { DragDropProvider, KeyboardSensor, PointerSensor, type DragEndEvent } from '@dnd-kit/react';

import { Button } from '@/components/core/Button';
import { InlineAlert } from '@/components/core/InlineAlert';
import { ResumeConfirmBar } from '@/components/core/ResumeConfirmBar';
import { Tabs } from '@/components/core/Tabs';
import { useDictionary } from '@/hooks/useDictionary';
import type { LaneRule, LanesBoardData, QueuedSubmission } from '@/lib/api/contracts';
import { interpolate } from '@/lib/interpolate';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { LaneColumn } from './LaneColumn';
import { LanesTableView } from './LanesTableView';
import {
  chipToRuleRequest,
  newRuleChip,
  planDrop,
  type LanesDragSource,
  type LanesDropTarget,
  type RuleChip,
} from './lanes-model';
import { SourceDock } from './SourceDock';
import { useLanesBoard } from './useLanesBoard';

export interface LanesBoardProps {
  readonly initialBoard: LanesBoardData;
  readonly permissionKeys: readonly string[];
}

export function LanesBoard({ initialBoard, permissionKeys }: LanesBoardProps): React.JSX.Element {
  const copy = useDictionary().submissions.lanesBoard;
  const canEdit = hasEffectivePermission(new Set(permissionKeys), 'container:control');
  const controller = useLanesBoard(initialBoard);
  const { board } = controller;
  const [view, setView] = useState<'board' | 'table'>('board');
  const [chips, setChips] = useState<RuleChip[]>([]);
  const [nextChip, setNextChip] = useState(1);

  const addChip = (scope: RuleChip['scope']): void => {
    setChips((previous) => [...previous, newRuleChip(nextChip, scope)]);
    setNextChip((value) => value + 1);
  };
  const changeChip = (chipId: number, patch: Partial<RuleChip>): void => {
    setChips((previous) => previous.map((chip) => (chip.chipId === chipId ? { ...chip, ...patch } : chip)));
  };
  const removeChip = (chipId: number): void => {
    setChips((previous) => previous.filter((chip) => chip.chipId !== chipId));
  };

  const handleDrop = (source: LanesDragSource | null, target: LanesDropTarget | null): void => {
    if (!canEdit) return;
    const plan = planDrop(board, source, target);
    if (plan.kind === 'assign-worker') {
      const worker = board.workerServices.find((service) => service.id === plan.workerServiceId);
      const lane = board.lanes.find((row) => row.id === plan.laneId);
      if (worker === undefined || lane === undefined) return;
      void controller.assignWorker(
        plan.laneId,
        plan.workerServiceId,
        true,
        interpolate(copy.workerAssigned, { worker: worker.name, lane: lane.name }),
      );
      return;
    }
    if (plan.kind === 'create-rule') {
      const lane = board.lanes.find((row) => row.id === plan.laneId);
      if (lane === undefined) return;
      void controller
        .createRule(plan.laneId, chipToRuleRequest(plan.chip), interpolate(copy.ruleCreated, { lane: lane.name }))
        .then((rule) => {
          if (rule !== null) removeChip(plan.chip.chipId);
        });
      return;
    }
    if (plan.kind === 'assign-submission') {
      const lane = board.lanes.find((row) => row.id === plan.laneId);
      if (lane === undefined) return;
      void controller.assignSubmission(
        plan.submissionId,
        plan.laneId,
        plan.fromLaneId,
        interpolate(copy.submissionAssigned, { id: plan.submissionId, lane: lane.name }),
      );
      return;
    }
    if (plan.kind === 'unassign-submission') {
      void controller.unassignSubmission(
        plan.submissionId,
        plan.fromLaneId,
        interpolate(copy.submissionUnassigned, { id: plan.submissionId }),
      );
    }
  };

  const onDragEnd = (event: DragEndEvent): void => {
    if (event.canceled) return;
    const source = (event.operation.source?.data ?? null) as LanesDragSource | null;
    const target = (event.operation.target?.data ?? null) as LanesDropTarget | null;
    handleDrop(source, target);
  };

  const removeWorker = (laneId: number, workerServiceId: number, label: string): void => {
    void controller.removeWorker(laneId, workerServiceId, label);
  };
  const removeRule = (rule: LaneRule, label: string): void => {
    void controller.removeRule(rule, label);
  };
  const unassignSubmission = (item: QueuedSubmission, label: string): void => {
    if (item.laneId !== null) void controller.unassignSubmission(item.submissionId, item.laneId, label);
  };

  return (
    <div className="flex flex-col gap-4">
      {controller.pendingMove !== null && (
        <ResumeConfirmBar
          title={copy.resumeTitle}
          description={copy.resumeDescription}
          confirmLabel={copy.resumeConfirm}
          discardLabel={copy.resumeDiscard}
          onConfirm={(): void => { void controller.resumeMove(); }}
          onDiscard={controller.discardMove}
          busy={controller.busy}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          items={[
            { id: 'board', label: copy.canvasView },
            { id: 'table', label: copy.tableView },
          ]}
          activeId={view}
          ariaLabel={copy.viewLabel}
          onSelect={(id): void => setView(id as 'board' | 'table')}
        />
        <p className="text-xs text-muted-foreground">{copy.precedence}</p>
      </div>

      {controller.feedback !== null && (
        <InlineAlert
          tone={controller.feedback.tone === 'error' ? 'destructive' : 'info'}
          title={controller.feedback.tone === 'error' ? copy.actionFailed : undefined}
          actions={
            <Button size="sm" variant="ghost" onClick={controller.dismissFeedback}>{copy.dismiss}</Button>
          }
        >
          {controller.feedback.message}
        </InlineAlert>
      )}

      {view === 'board' ? (
        <DragDropProvider sensors={[PointerSensor, KeyboardSensor]} onDragEnd={onDragEnd}>
          <div className="lanes-layout">
            <SourceDock
              board={board}
              copy={copy}
              chips={chips}
              onAddChip={addChip}
              onChangeChip={changeChip}
              onRemoveChip={removeChip}
            />
            <div className="lanes-columns">
              {board.lanes.map((lane) => (
                <LaneColumn
                  key={lane.id}
                  board={board}
                  lane={lane}
                  copy={copy}
                  liveByServiceId={controller.liveByServiceId}
                  canEdit={canEdit}
                  busy={controller.busy}
                  onRemoveWorker={removeWorker}
                  onRemoveRule={removeRule}
                  onUnassignSubmission={unassignSubmission}
                />
              ))}
              {board.lanes.length === 0 && (
                <p className="text-sm text-muted-foreground">{copy.dropHint}</p>
              )}
            </div>
          </div>
        </DragDropProvider>
      ) : (
        <LanesTableView
          board={board}
          copy={copy}
          liveByServiceId={controller.liveByServiceId}
          canEdit={canEdit}
          busy={controller.busy}
          onRemoveWorker={removeWorker}
          onRemoveRule={removeRule}
          onUnassignSubmission={unassignSubmission}
          onUpdateLane={(laneId, update, label): void => { void controller.updateLaneFields(laneId, update, label); }}
        />
      )}

      {controller.undo !== null && (
        <div className="lanes-undo" role="status">
          <span className="text-sm text-foreground">{controller.undo.label}</span>
          <Button size="sm" variant="secondary" loading={controller.busy} onClick={(): void => { void controller.undoLast(); }}>
            {copy.undo}
          </Button>
          <Button size="sm" variant="ghost" onClick={controller.dismissUndo}>{copy.dismiss}</Button>
        </div>
      )}
    </div>
  );
}
