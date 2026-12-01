'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { moveEvaluationLane } from '@/app/actions/evaluationLanes';
import { Button } from '@/components/core/Button';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import type { Dictionary } from '@/lib/dictionary';
import { cn } from '@/lib/utils';

const FIELD_CLASSES =
  'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20';
const MAX_REASON_LENGTH = 500;
/** The empty option clears the lane rather than naming one. */
const UNASSIGNED_VALUE = '';

interface MoveLaneSelectorProps {
  submissionId: number;
  lanes: readonly { id: number; name: string }[];
  /** Unknown from the record-page entry point, where it only suppresses a no-op move. */
  currentLaneId?: number | null;
  labels: Dictionary['submissions'];
  canMove: boolean;
  onMoved?: () => void;
}

export function MoveLaneSelector({
  submissionId,
  lanes,
  currentLaneId = null,
  labels,
  canMove,
  onMoved,
}: MoveLaneSelectorProps): React.ReactNode {
  const router = useRouter();
  const runAction = useActionFeedback();
  const [laneValue, setLaneValue] = useState(UNASSIGNED_VALUE);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);

  const selectedLaneId = laneValue === UNASSIGNED_VALUE ? null : Number(laneValue);
  const isUnchanged = selectedLaneId === currentLaneId;

  const handleMove = async (): Promise<void> => {
    setReasonError(null);
    setIsMoving(true);
    try {
      const outcome = await runAction(
        { pending: 'Moving evaluation lane…', success: 'Lane moved', failure: 'Lane move failed' },
        () => moveEvaluationLane(submissionId, selectedLaneId, reason.trim()),
      );
      if (outcome?.field === 'reason') {
        setReasonError(outcome.error ?? 'Invalid reason');
        reasonInputRef.current?.focus();
      } else if (outcome?.success) {
        setReason('');
        router.refresh();
        onMoved?.();
      } else if (outcome?.error !== undefined) {
        setReasonError(outcome.error);
      }
    } finally {
      setIsMoving(false);
    }
  };

  if (!canMove) {
    return null;
  }

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
      <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{labels.laneMoveTitle}</h3>
      <div className="space-y-1.5">
        <label htmlFor="move-lane-name" className="text-sm font-medium text-foreground ml-1">{labels.laneName}</label>
        <select
          id="move-lane-name"
          value={laneValue}
          onChange={(event) => setLaneValue(event.target.value)}
          disabled={isMoving}
          className={FIELD_CLASSES}
        >
          <option value={UNASSIGNED_VALUE}>{labels.laneUnassigned}</option>
          {lanes.map((lane) => (
            <option key={lane.id} value={lane.id}>{lane.name}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="move-lane-reason" className="text-sm font-medium text-foreground ml-1">
          {labels.laneReason} <span aria-hidden="true">*</span>
        </label>
        <textarea
          ref={reasonInputRef}
          id="move-lane-reason"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (reasonError !== null) setReasonError(null);
          }}
          rows={3}
          maxLength={MAX_REASON_LENGTH}
          placeholder={labels.laneReasonPlaceholder}
          disabled={isMoving}
          aria-invalid={reasonError !== null ? true : undefined}
          aria-describedby={reasonError !== null ? 'move-lane-reason-error move-lane-reason-hint' : 'move-lane-reason-hint'}
          title={reasonError ?? undefined}
          className={cn(FIELD_CLASSES, 'min-h-20')}
        />
        <div className="flex items-start justify-between gap-2">
          <div>
            {reasonError !== null && (
              <p id="move-lane-reason-error" role="alert" className="text-xs text-destructive ml-1">{reasonError}</p>
            )}
            <p id="move-lane-reason-hint" className="text-xs text-muted-foreground ml-1">{labels.laneReasonHint}</p>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums shrink-0" aria-hidden="true">
            {reason.length}/{MAX_REASON_LENGTH}
          </span>
        </div>
      </div>
      <Button
        variant="positive"
        size="sm"
        loading={isMoving}
        disabled={isMoving || isUnchanged || reason.trim().length === 0}
        onClick={() => { void handleMove(); }}
      >
        {labels.laneMoveSubmit}
      </Button>
    </div>
  );
}
