import { StateChip } from '@/components/core/StateChip';
import { cn } from '@/lib/utils';

export type ServiceState = 'ok' | 'degraded' | 'down';

/** The badge treatment per state: only a state may take a status colour. */
const STATE_TONE: Record<ServiceState, 'success' | 'warning' | 'destructive'> = {
  ok: 'success',
  degraded: 'warning',
  down: 'destructive',
};

/** The system-state strip: the state word, the count behind it, and nothing else. */
export function ServiceStateCard({
  status,
  label,
  detail,
}: {
  readonly status: ServiceState;
  readonly label: string;
  readonly detail: string;
}): React.JSX.Element {
  const isDown = status === 'down';
  return (
    <section
      // A live region, so a screen reader announces a state change instead of requiring a scan.
      aria-live="polite"
      aria-label={label}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-3',
        isDown && 'border-destructive',
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
        <StateChip tone={STATE_TONE[status]} label={status} />
      </div>
      <p className="text-sm font-normal text-foreground">{detail}</p>
    </section>
  );
}
