/**
 * Buckets dated events into one count per day, oldest first, for a sparkline.
 *
 * WHY a pure helper: a trend on the panel is only honest when it is counted from stored timestamps.
 * Keeping the arithmetic out of the query and out of the component makes it testable, and makes it
 * obvious that an empty or single-day series cannot be drawn as a trend.
 */
export interface DailyBucketOptions {
  /** How many days the series covers, ending today. */
  readonly days: number;
  /** The day the series ends on; injected so tests are not clock-dependent. */
  readonly now: Date;
}

export function bucketDailyCounts(
  timestamps: readonly (string | null | undefined)[],
  { days, now }: DailyBucketOptions,
): number[] {
  const buckets = new Array<number>(Math.max(days, 0)).fill(0);
  if (days <= 0) return buckets;
  const end = new Date(now).setHours(0, 0, 0, 0);
  const start = end - (days - 1) * 24 * 60 * 60 * 1000;
  for (const value of timestamps) {
    if (value === null || value === undefined) continue;
    const time = new Date(value).getTime();
    if (!Number.isFinite(time) || time < start) continue;
    const index = Math.floor((new Date(time).setHours(0, 0, 0, 0) - start) / (24 * 60 * 60 * 1000));
    if (index >= 0 && index < days) buckets[index] += 1;
  }
  return buckets;
}

/** One row that starts being counted on `start` and stops on `end` (null means still open). */
export interface OpenInterval {
  readonly start: string | Date;
  readonly end?: string | Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayStart(value: Date): number {
  const copy = new Date(value);
  copy.setHours(0, 0, 0, 0);
  return copy.getTime();
}

/**
 * How many rows were open on each day of the window, oldest first.
 *
 * WHY this and not a bucket of creation dates: a count of rows that were created on a day says nothing
 * about how many were open on that day. A row counts from the day its interval starts until the day it
 * ends, so a finding first seen eleven days ago and still unresolved is counted on all eleven days.
 * That is what the stored `first_seen`/`resolved_at` (and `created_at`/`ended_at`) columns mean.
 */
export function openCountSeries(
  intervals: readonly OpenInterval[],
  { days, now }: DailyBucketOptions,
): number[] {
  const series = new Array<number>(Math.max(days, 0)).fill(0);
  if (days <= 0) return series;
  const last = dayStart(now);
  const first = last - (days - 1) * DAY_MS;
  for (const interval of intervals) {
    const start = dayStart(new Date(interval.start));
    if (!Number.isFinite(start)) continue;
    const rawEnd = interval.end === null || interval.end === undefined ? null : dayStart(new Date(interval.end));
    const end = rawEnd === null || !Number.isFinite(rawEnd) ? null : rawEnd;
    for (let index = 0; index < days; index += 1) {
      const day = first + index * DAY_MS;
      if (start <= day && (end === null || end > day)) series[index] += 1;
    }
  }
  return series;
}

