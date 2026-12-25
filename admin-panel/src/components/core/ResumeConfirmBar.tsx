'use client';

import { Button } from '@/components/core/Button';
import { cn } from '@/lib/utils';

export interface ResumeConfirmBarProps {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly discardLabel: string;
  readonly onConfirm: () => void;
  readonly onDiscard: () => void;
  readonly busy?: boolean;
  readonly className?: string;
}

/**
 * The page-top bar an interrupted write waits behind. It never resumes on its own: the write runs
 * only when the admin presses the one primary action, and the dismiss drops it.
 */
export function ResumeConfirmBar({
  title,
  description,
  confirmLabel,
  discardLabel,
  onConfirm,
  onDiscard,
  busy = false,
  className,
}: ResumeConfirmBarProps): React.JSX.Element {
  return (
    <section
      data-resume-bar=""
      aria-label={title}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border border-border border-l-4 border-l-primary bg-card px-3 py-3',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="positive" size="sm" loading={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={busy}>
          {discardLabel}
        </Button>
      </div>
    </section>
  );
}
