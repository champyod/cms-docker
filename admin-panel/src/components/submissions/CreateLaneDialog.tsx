'use client';

import { useState } from 'react';

import { createEvaluationLane } from '@/app/actions/evaluationLanes';
import type { EvaluationWorkerSummary } from '@/app/actions/evaluationWorkers';
import { Button } from '@/components/core/Button';
import { Dialog } from '@/components/core/Dialog';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import type { Dictionary } from '@/lib/dictionary';

const FIELD_CLASSES =
  'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring';
const MAX_LANE_NAME_LENGTH = 64;
const MAX_REASON_LENGTH = 500;
const NO_WORKER_VALUE = '';

// Why one wrapper: the dialog stacks three labelled controls, and a per-field
// label block is the only thing that differs between them.
function DialogField({ id, label, children }: { id: string; label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium ml-1">{label}</label>
      {children}
    </div>
  );
}

export function CreateLaneDialog({
  workers,
  laneNames,
  labels,
  onClose,
  onDone,
}: {
  workers: readonly EvaluationWorkerSummary[];
  laneNames: readonly string[];
  labels: Dictionary['submissions'];
  onClose: () => void;
  onDone: () => void;
}): React.ReactNode {
  const runAction = useActionFeedback();
  const [name, setName] = useState('');
  const [workerValue, setWorkerValue] = useState(NO_WORKER_VALUE);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = name.trim().length > 0 && reason.trim().length > 0 && !busy;

  const handleCreate = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const workerId = workerValue === NO_WORKER_VALUE ? null : Number(workerValue);
      const outcome = await runAction(
        { pending: 'Creating lane…', success: 'Lane created', failure: 'Lane creation failed' },
        () => createEvaluationLane(name.trim(), workerId, reason.trim()),
      );
      if (outcome?.success) {
        onDone();
      } else if (outcome?.error !== undefined) {
        setError(outcome.error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={true}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={labels.laneCreateTitle}
      description={labels.laneCreateDescription}
      pending={busy}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>{labels.laneCancel}</Button>
          <Button variant="positive" size="sm" loading={busy} disabled={!canSubmit} onClick={() => { void handleCreate(); }}>
            {labels.laneCreateSubmit}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <DialogField id="create-lane-name" label={labels.laneName}>
          <input
            id="create-lane-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_LANE_NAME_LENGTH}
            placeholder={labels.laneNamePlaceholder}
            list="create-lane-existing"
            disabled={busy}
            className={FIELD_CLASSES}
          />
        </DialogField>
        {/* Naming an existing lane is a mistake, not a shortcut, so the list only suggests. */}
        <datalist id="create-lane-existing">
          {laneNames.map((lane) => <option key={lane} value={lane} />)}
        </datalist>
        <DialogField id="create-lane-worker" label={labels.laneWorker}>
          <select
            id="create-lane-worker"
            value={workerValue}
            onChange={(event) => setWorkerValue(event.target.value)}
            disabled={busy}
            className={FIELD_CLASSES}
          >
            <option value={NO_WORKER_VALUE}>{labels.laneWorkerAny}</option>
            {workers.map((worker) => (
              <option key={worker.id} value={worker.id}>
                {worker.name}{worker.connected ? '' : ` — ${labels.laneWorkerUnbound}`}
              </option>
            ))}
          </select>
        </DialogField>
        <DialogField id="create-lane-reason" label={labels.laneReason}>
          <textarea
            id="create-lane-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={MAX_REASON_LENGTH}
            placeholder={labels.laneCreateReasonPlaceholder}
            disabled={busy}
            className={FIELD_CLASSES}
          />
        </DialogField>
        {error !== null && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    </Dialog>
  );
}
