import type { ReactNode } from 'react';

import { TrendChart } from '@/components/core/charts/TrendChart';
import { StatusPill } from '@/components/core/StatusPill';

export interface SystemSummaryItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly series?: readonly number[];
  readonly trendLabel?: string;
  readonly action?: ReactNode;
  readonly broken?: boolean;
}

/** Rows keep context from competing with the chart and attention rail. */
export function SystemSummary({
  title,
  items,
}: {
  readonly title: ReactNode;
  readonly items: readonly SystemSummaryItem[];
}): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <section className="border-t-[3px] border-[var(--ink)]">
      <h2 className="pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      <ul className="divide-y divide-[var(--border)]">
        {items.map((item) => (
          <li
            key={item.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-1.5 md:grid-cols-[1.1fr_1fr_120px_auto]"
          >
            <span className="min-w-0 text-sm font-normal text-foreground">{item.label}</span>
            {item.broken === true ? (
              <StatusPill
                status="offline"
                label={item.value}
                showDot={false}
                className="text-right md:text-left"
                labelClassName="text-sm font-semibold normal-case tabular-nums"
              />
            ) : (
              <span className="text-right text-sm font-semibold tabular-nums md:text-left">{item.value}</span>
            )}
            {item.series !== undefined && item.series.length > 0 && (
              <span className="hidden md:block">
                <TrendChart
                  label={item.trendLabel ?? ''}
                  points={item.series}
                  height={22}
                  tone={item.broken === true ? 'danger' : 'normal'}
                />
              </span>
            )}
            {item.action !== undefined && <span className="text-right text-xs">{item.action}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
