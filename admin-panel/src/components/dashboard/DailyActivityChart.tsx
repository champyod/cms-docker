import type { ReactNode } from 'react';

import { TrendBars, type TrendPoint } from '@/components/core/charts/TrendBars';

/** How many trailing buckets the comparison averages over. */
const MEAN_WINDOW = 7;

export interface DailyActivityChartProps {
  /** What the series counts, e.g. "Submissions per day". */
  readonly title: ReactNode;
  /** One entry per day, oldest first; the last entry is today. */
  readonly points: readonly TrendPoint[];
  /** Names the newest value, because the largest number on the page must say what it is. */
  readonly todayLabel: ReactNode;
  /** Formats the trailing average, so word order and rounding follow the reader's language. */
  readonly formatMean: (mean: number) => ReactNode;
  /** Names the first, middle and last bucket under the bars. */
  readonly axis: readonly [string, string, string];
}

/**
 * The day's count as the page's subject: the number, how it compares with the week, and the shape.
 *
 * Why the mean is computed here rather than passed in: it is a function of the series the bars
 * draw, so a caller supplying both could publish an average the chart beside it contradicts.
 */
export function DailyActivityChart({
  title,
  points,
  todayLabel,
  formatMean,
  axis,
}: DailyActivityChartProps): React.JSX.Element {
  const today = points.at(-1)?.value ?? 0;
  const window = points.slice(-MEAN_WINDOW);
  const mean = window.length > 0 ? window.reduce((sum, point) => sum + point.value, 0) / window.length : 0;

  return (
    <section className="flex min-h-0 flex-col border-t-[3px] border-[var(--ink)] pt-2 pb-3">
      <div className="flex flex-wrap items-end justify-between gap-1.5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">{title}</h2>
        <p className="text-2xl font-medium leading-none text-foreground">
          {today}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {todayLabel} {formatMean(mean)}
          </span>
        </p>
      </div>
      <div className="mt-2 min-h-14 flex-1">
        <TrendBars label={typeof title === 'string' ? title : ''} points={points} height={96} />
      </div>
      <div className="mt-1 flex justify-between text-xs font-normal text-muted-foreground">
        <span>{axis[0]}</span>
        <span>{axis[1]}</span>
        <span>{axis[2]}</span>
      </div>
    </section>
  );
}
