import type { ReactNode } from 'react';

export interface StatCardProps {
  /** Stable identity, so a reordered row keeps its DOM node. */
  readonly id: string;
  /** What the number is. A label, not a sentence. */
  readonly label: ReactNode;
  /** The number itself, formatted by the caller. */
  readonly value: ReactNode;
  /** The comparison that makes the number decidable, when the number alone would mislead. */
  readonly reference?: ReactNode;
}

/** The dashboard metric row: label, number, optional reference. */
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
      {totals.map((total) => (
        <div
          key={total.id}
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
