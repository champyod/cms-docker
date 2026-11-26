import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type ServiceState = 'ok' | 'degraded' | 'down';

/** The badge treatment per service state. Only a state gets a status colour. */
const STATE_BADGE: Record<ServiceState, { variant: 'success' | 'warning' | 'destructive'; key: string }> = {
  ok: { variant: 'success', key: 'ok' },
  degraded: { variant: 'warning', key: 'degraded' },
  down: { variant: 'destructive', key: 'down' },
};

/**
 * The dashboard's system-state card.
 *
 * WHY it is not `StatusBadge`: that component owns a `<h3>` and its own text sizes, so every page
 * that showed a service state also got a heading at a size the page did not choose, and the words
 * "System Status" in English only. This card states the state, the count behind it and nothing
 * else; the archetype owns the size and the page supplies the words.
 */
export function ServiceStateCard({
  status,
  running,
  total,
  label,
  detail,
}: {
  readonly status: ServiceState;
  readonly running: number;
  readonly total: number;
  readonly label: string;
  readonly detail: string;
}): React.JSX.Element {
  const badge = STATE_BADGE[status] ?? STATE_BADGE.down;
  const isDown = status === 'down';
  return (
    <section
      // A status region, not decoration: a reader using a screen reader is told when the state
      // changes rather than having to go looking for it.
      aria-live="polite"
      aria-label={label}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-[3px] border-[var(--ink)] bg-card p-3',
        isDown && 'border-destructive',
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
        <Badge variant={badge.variant}>{status}</Badge>
      </div>
      <p className="text-sm font-normal text-foreground">{detail}</p>
    </section>
  );
}
