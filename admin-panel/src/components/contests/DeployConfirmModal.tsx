'use client';

import { Button } from '@/components/core/Button';
import { Dialog } from '@/components/core/Dialog';
import { CheckCircle2, Loader2, Rocket } from 'lucide-react';
import type { DeployPhase } from '@/hooks/useDeployContest';

const BUSY_PHASES: DeployPhase[] = ['deploying', 'polling'];

interface DeployConfirmModalProps {
  isOpen: boolean;
  phase: DeployPhase;
  targetLabel: string;
  extraNote?: string;
  onClose: () => void;
  onConfirm: () => void;
}

// Why: deploying always replaces the active contest, so the consequence is the modal's default note —
// callers may override it but can never forget it.
const DEFAULT_EXTRA_NOTE = 'The previous active contest will be deactivated.';

/**
 * Phase-aware deploy dialog shared by ContestList and the Contest record header. Close is locked while a
 * deploy runs.
 *
 * Topic 18 (2026-11-30) fixed the dialog widths and put them on the shared Dialog; this one used to spell
 * sm:max-w-md itself, which is the confirm width, so it now asks for that job by name. The close control
 * is withheld while the action runs: a busy dialog must not offer a dismissal it refuses.
 */
export function DeployConfirmModal({ isOpen, phase, targetLabel, extraNote = DEFAULT_EXTRA_NOTE, onClose, onConfirm }: DeployConfirmModalProps) {
  const busy = BUSY_PHASES.includes(phase);
  const idle = phase === 'idle' || phase === 'already_running';

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      title={busy ? 'Deploying Contest...' : 'Confirm Deploy'}
      width="confirm"
      pending={busy}
      showCloseButton={!busy}
    >
      <div className="space-y-4">
        {idle && (
          <>
            <p className="text-sm text-muted-foreground">
              This will mark <strong className="text-foreground">{targetLabel}</strong> as the active contest,
              run the config sync, and restart the contest stack. {extraNote}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>Cancel</Button>
              <Button variant="positive" icon={Rocket} onClick={onConfirm}>Deploy</Button>
            </div>
          </>
        )}
        {busy && (
          <div className="flex flex-col items-center gap-4 py-6">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">
              {phase === 'deploying' ? 'Starting deploy...' : 'Deploying contest stack...'}
            </p>
          </div>
        )}
        {phase === 'completed' && (
          <div className="flex flex-col items-center gap-4 py-6">
            <CheckCircle2 className="h-8 w-8 text-success" />
            <p className="text-sm font-medium text-success">Contest deployed successfully!</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
