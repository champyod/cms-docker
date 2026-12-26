'use client';

import { useRef } from 'react';
import { useDraggable } from '@dnd-kit/react';

import type { QueuedSubmission, ServiceRecord } from '@/lib/api/contracts';
import { interpolate } from '@/lib/interpolate';
import type { LanesDragSource, RuleChip } from './lanes-model';
import type { LanesCopy } from './lanes-types';

type DragData = LanesDragSource & Record<string, unknown>;

export function DockWorkerCard({
  service,
  copy,
}: {
  readonly service: ServiceRecord;
  readonly copy: LanesCopy;
}): React.JSX.Element {
  const data: DragData = {
    kind: 'worker',
    workerServiceId: service.id,
    label: service.name,
  };
  const { ref, isDragging } = useDraggable({ id: `dock-worker:${service.id}`, data });
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={interpolate(copy.dragWorker, { worker: service.name })}
      className="lanes-card"
      data-dragging={isDragging ? 'true' : 'false'}
    >
      <span className="lanes-card-title">{service.name}</span>
      <span className="lanes-card-sub">{`${service.host}:${service.http_port ?? '?'}`}</span>
    </div>
  );
}

export function DockSubmissionCard({
  item,
  copy,
}: {
  readonly item: QueuedSubmission;
  readonly copy: LanesCopy;
}): React.JSX.Element {
  const data: DragData = {
    kind: 'submission',
    submissionId: item.submissionId,
    fromLaneId: item.laneId,
    label: `${item.username} #${item.submissionId}`,
  };
  const { ref, isDragging } = useDraggable({ id: `submission:${item.submissionId}`, data });
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={interpolate(copy.dragSubmission, { id: item.submissionId })}
      className="lanes-card"
      data-dragging={isDragging ? 'true' : 'false'}
    >
      <span className="lanes-card-title">{`#${item.submissionId} ${item.username}`}</span>
      <span className="lanes-card-sub">{item.taskName}</span>
    </div>
  );
}

export function LaneSubmissionCard({
  item,
  copy,
}: {
  readonly item: QueuedSubmission;
  readonly copy: LanesCopy;
}): React.JSX.Element {
  const data: DragData = {
    kind: 'submission',
    submissionId: item.submissionId,
    fromLaneId: item.laneId,
    label: `${item.username} #${item.submissionId}`,
  };
  const { ref, isDragging } = useDraggable({ id: `submission:${item.submissionId}`, data });
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={interpolate(copy.dragSubmission, { id: item.submissionId })}
      className="lanes-card"
      data-dragging={isDragging ? 'true' : 'false'}
    >
      <span className="lanes-card-title">{`#${item.submissionId} ${item.username}`}</span>
      <span className="lanes-card-sub">{item.taskName}</span>
    </div>
  );
}

interface RuleChipCardProps {
  readonly chip: RuleChip;
  readonly copy: LanesCopy;
  readonly onChange: (patch: Partial<RuleChip>) => void;
  readonly onRemove: () => void;
}

function chipLabel(chip: RuleChip, copy: LanesCopy): string {
  if (chip.scope === 'user_contest') {
    return interpolate(copy.chips.userContest, {
      user: chip.userId ?? '?',
      contest: chip.contestId ?? '?',
    });
  }
  if (chip.scope === 'team_contest') {
    return interpolate(copy.chips.teamContest, {
      team: chip.teamId ?? '?',
      contest: chip.contestId ?? '?',
    });
  }
  return interpolate(copy.chips.task, { task: chip.taskId ?? '?' });
}

export function RuleChipCard({ chip, copy, onChange, onRemove }: RuleChipCardProps): React.JSX.Element {
  const handleRef = useRef<HTMLSpanElement | null>(null);
  const data: DragData = { kind: 'rule', chip };
  const { ref, isDragging } = useDraggable({
    id: `chip:${chip.chipId}`,
    data,
    handle: handleRef as React.RefObject<Element>,
  });
  const number = (value: number | undefined): string => (value === undefined ? '' : String(value));
  const commit = (key: keyof RuleChip) => (raw: string): void => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed)) onChange({ [key]: parsed });
  };
  return (
    <div ref={ref} className="lanes-chip" data-dragging={isDragging ? 'true' : 'false'}>
      <span ref={handleRef} className="lanes-drag-handle" aria-hidden="true">::</span>
      <div className="lanes-chip-fields">
        {chip.scope === 'task' ? (
          <input
            className="lanes-chip-input"
            aria-label={copy.table.task}
            type="number"
            defaultValue={number(chip.taskId)}
            onBlur={(event): void => commit('taskId')(event.currentTarget.value)}
          />
        ) : (
          <>
            <input
              className="lanes-chip-input"
              aria-label={chip.scope === 'user_contest' ? copy.table.user : copy.workers}
              type="number"
              defaultValue={number(chip.scope === 'user_contest' ? chip.userId : chip.teamId)}
              onBlur={(event): void =>
                commit(chip.scope === 'user_contest' ? 'userId' : 'teamId')(event.currentTarget.value)}
            />
            <input
              className="lanes-chip-input"
              aria-label={copy.table.lane}
              type="number"
              defaultValue={number(chip.contestId)}
              onBlur={(event): void => commit('contestId')(event.currentTarget.value)}
            />
          </>
        )}
      </div>
      <span className="sr-only">{chipLabel(chip, copy)}</span>
      <button type="button" className="lanes-chip-remove" aria-label={copy.table.remove} onClick={onRemove}>x</button>
    </div>
  );
}
