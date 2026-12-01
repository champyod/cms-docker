'use client';

import { DndContext, PointerSensor, useDroppable, useSensor, type DragEndEvent } from '@dnd-kit/core';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

import type { LaneBoard as LaneBoardData, LaneBoardItem } from '@/app/actions/evaluationLaneBoard';
import type { EvaluationWorkerSummary } from '@/app/actions/evaluationWorkers';
import { Badge } from '@/components/core/Badge';
import { Button } from '@/components/core/Button';
import { EmptyState } from '@/components/core/EmptyState';
import type { Dictionary } from '@/lib/dictionary';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { cn } from '@/lib/utils';

import { CreateLaneDialog } from './CreateLaneDialog';
import { LaneCard, type PendingDrop } from './LaneCard';
import { LaneWorkerAssignment } from './LaneWorkerAssignment';

const UNASSIGNED_DROP_ID = 'drop:unassigned';
const LANE_DROP_PREFIX = 'drop:lane:';

interface LaneBoardProps {
  board: LaneBoardData;
  permissionKeys: readonly string[];
  labels: Dictionary['submissions'];
  locale: string;
}

/** null targets the unassigned column; undefined means a drop id this board does not own. */
function readTargetLaneId(dropId: string): number | null | undefined {
  if (dropId === UNASSIGNED_DROP_ID) return null;
  if (!dropId.startsWith(LANE_DROP_PREFIX)) return undefined;
  const laneId = Number(dropId.slice(LANE_DROP_PREFIX.length));
  return Number.isInteger(laneId) ? laneId : undefined;
}

export function LaneBoard({ board, permissionKeys, labels, locale }: LaneBoardProps): React.ReactNode {
  const router = useRouter();
  const sensor = useSensor(PointerSensor, { activationConstraint: { distance: 4 } });
  const effective = useMemo(() => new Set(permissionKeys), [permissionKeys]);
  // Why lane_move and not lane_assign: administering the lane set is the wider of the two
  // keys, and a card that already sits in a lane is a move rather than a first placement.
  const canMove = hasEffectivePermission(effective, 'evaluation:lane_move');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingDrop | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const laneOptions = useMemo(
    () => board.lanes.map((lane) => ({ id: lane.id, name: lane.name })),
    [board],
  );

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (over === null || !canMove) return;

    const sourceLaneId = (active.data.current?.laneId ?? null) as number | null;
    const targetLaneId = readTargetLaneId(String(over.id));
    if (targetLaneId === undefined || targetLaneId === sourceLaneId) return;

    const target = laneOptions.find((lane) => lane.id === targetLaneId);
    if (targetLaneId !== null && target === undefined) return;

    // Why confirm rather than move on drop: a lane change needs an audited reason, so the drop
    // stages the target and the same move action runs once the reason is entered.
    setPending({
      submissionId: Number(active.id),
      laneId: targetLaneId,
      laneName: target?.name ?? labels.laneUnassigned,
    });
    setExpandedId(Number(active.id));
  };

  const finish = (): void => {
    setPending(null);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={board.waitingSource === 'rpc' ? 'success' : 'neutral'}>
          {board.waitingSource === 'rpc' ? labels.laneSourceLive : labels.laneSourceDatabase}
        </Badge>
        {canMove && (
          <Button variant="secondary" size="sm" onClick={() => setCreateOpen(true)}>
            {labels.laneCreate}
          </Button>
        )}
      </div>

      {board.lanes.length === 0 && board.unassignedTotal === 0 ? (
        <EmptyState title={labels.laneBoardEmptyTitle} description={labels.laneBoardEmptyDescription} />
      ) : (
        <DndContext sensors={[sensor]} onDragEnd={handleDragEnd}>
          {/* Why no row virtualisation: the server caps every column before it reaches here,
              and dnd-kit measures the drag handles it mounted — unmounting a row mid-drag
              turns a live drop target into a dead one. */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <LaneColumn
              dropId={UNASSIGNED_DROP_ID}
              laneId={null}
              workerId={null}
              workers={board.workers}
              title={labels.laneUnassigned}
              subtitle={labels.laneUnassignedHint}
              count={board.unassignedTotal}
              items={board.unassigned}
              laneOptions={laneOptions}
              labels={labels}
              locale={locale}
              canMove={canMove}
              expandedId={expandedId}
              pending={pending}
              onToggle={(id) => setExpandedId((current) => (current === id ? null : id))}
              onDone={finish}
              onCancelDrop={() => setPending(null)}
            />
            {board.lanes.map((lane) => (
              <LaneColumn
                key={lane.id}
                dropId={`${LANE_DROP_PREFIX}${lane.id}`}
                laneId={lane.id}
                workerId={lane.workerId}
                workers={board.workers}
                title={lane.name}
                subtitle={lane.workerName ?? labels.laneWorkerUnbound}
                count={lane.items.length}
                items={lane.items}
                laneOptions={laneOptions}
                labels={labels}
                locale={locale}
                canMove={canMove}
                expandedId={expandedId}
                pending={pending}
                onToggle={(id) => setExpandedId((current) => (current === id ? null : id))}
                onDone={finish}
                onCancelDrop={() => setPending(null)}
              />
            ))}
          </div>
        </DndContext>
      )}

      {createOpen && (
        <CreateLaneDialog
          workers={board.workers}
          laneNames={laneOptions.map((lane) => lane.name)}
          labels={labels}
          onClose={() => setCreateOpen(false)}
          onDone={() => { setCreateOpen(false); router.refresh(); }}
        />
      )}
    </div>
  );
}

function LaneColumn({
  dropId, laneId, workerId, workers, title, subtitle, count, items, laneOptions, labels, locale,
  canMove, expandedId, pending, onToggle, onDone, onCancelDrop,
}: {
  dropId: string; laneId: number | null; workerId: number | null; workers: readonly EvaluationWorkerSummary[];
  title: string; subtitle: string; count: number; items: readonly LaneBoardItem[];
  laneOptions: readonly { id: number; name: string }[]; labels: Dictionary['submissions']; locale: string;
  canMove: boolean; expandedId: number | null; pending: PendingDrop | null;
  onToggle: (id: number) => void; onDone: () => void; onCancelDrop: () => void;
}): React.ReactNode {
  const { setNodeRef, isOver } = useDroppable({ id: dropId, disabled: !canMove });

  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cn('rounded-xl border border-border bg-muted/20 p-3 space-y-3', isOver && 'border-primary ring-2 ring-primary/30')}
    >
      <h2 className="text-sm font-semibold flex items-center justify-between">
        <span>{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      </h2>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{subtitle}</p>
        {/* Why the null guard: the unassigned bucket is not a lane row, so there is no
            worker for it to bind to and no lane id to record the change against. */}
        {laneId !== null && canMove && (
          <LaneWorkerAssignment laneId={laneId} workerId={workerId} workers={workers} labels={labels} />
        )}
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <LaneCard
            key={item.submissionId}
            item={item}
            laneOptions={laneOptions}
            labels={labels}
            locale={locale}
            canMove={canMove}
            expanded={expandedId === item.submissionId}
            pending={pending?.submissionId === item.submissionId ? pending : null}
            onToggle={() => onToggle(item.submissionId)}
            onDone={onDone}
            onCancelDrop={onCancelDrop}
          />
        ))}
      </div>
    </section>
  );
}
