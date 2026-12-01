'use client';

import { useEffect, useState } from 'react';

import { listEvaluationLanes } from '@/app/actions/evaluationLanes';
import { Button } from '@/components/core/Button';
import { Dialog } from '@/components/core/Dialog';
import { useDictionary } from '@/hooks/useDictionary';
import type { Dictionary } from '@/lib/dictionary';

import { MoveLaneSelector } from './MoveLaneSelector';

export interface MoveLaneDialogProps {
  readonly submissionId: number;
  readonly canMove: boolean;
  readonly navigation: Dictionary['navigation'];
}

interface LaneOption {
  id: number;
  name: string;
}

export function MoveLaneDialog({ submissionId, canMove, navigation }: MoveLaneDialogProps): React.JSX.Element | null {
  const labels = useDictionary().submissions;
  const [open, setOpen] = useState(false);
  const [lanes, setLanes] = useState<readonly LaneOption[]>([]);

  // Why load on open: the lane set is an operator-editable table, so a list captured when the
  // record page rendered would go stale, and an empty list made the selector offer nothing.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listEvaluationLanes()
      .then((rows) => { if (!cancelled) setLanes(rows); })
      .catch(() => { if (!cancelled) setLanes([]); });
    return () => { cancelled = true; };
  }, [open]);

  if (!canMove) return null;

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {labels.laneMoveTitle}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => setOpen(next)}
        title={`${labels.laneMoveTitle} — ${navigation.evaluation['submission-record'].label} #${submissionId}`}
        description={labels.laneCreateDescription}
      >
        {/* Why the shared selector: the lane board and this record entry point must
            enforce one reason rule and one double-submit guard, so the form is not
            reimplemented here. */}
        <MoveLaneSelector
          submissionId={submissionId}
          lanes={lanes}
          labels={labels}
          canMove={canMove}
          onMoved={() => setOpen(false)}
        />
      </Dialog>
    </>
  );
}
