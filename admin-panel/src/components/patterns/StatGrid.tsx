import type { ReactNode } from 'react';

export interface StatCardProps {
  /** What the number is. A label, not a sentence. */
  readonly label: ReactNode;
  /** The number itself, already formatted by the page. */
  readonly value: ReactNode;
  /** The comparison or the breakdown, when the count alone would mislead. */
  readonly reference?: ReactNode;
}

/**
 * The metric row the dashboard archetype owns.
 *
 * WHY it lives here and not in `core`: a metric is a composition (label, number, reference) rather
 * than a control, and the archetype is the only place that knows a dashboard shows them as a row
 * of equal cards. A page that draws its own grid picks its own column count and padding, and then
 * two dashboards disagree about what a metric is.
 */
export function StatGrid({
  totals,
  locale,
}: {
  readonly totals: readonly StatCardProps[];
  readonly locale?: string;
}): React.JSX.Element {
  const numberFormat = locale ? new Intl.NumberFormat(locale) : null;
  return (
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {totals.map((total, at) => (
        <div
          key={at}
          className="border-[3px] border-[var(--ink)] bg-card p-3"
        >
          <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{total.label}</dt>
          <dd className="mt-1 text-2xl font-medium leading-none text-foreground">
            {typeof total.value === 'number' && numberFormat
              ? numberFormat.format(total.value)
              : total.value}
          </dd>
          {total.reference !== undefined && (
            <dd className="mt-1 text-xs font-normal text-muted-foreground">{total.reference}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}
