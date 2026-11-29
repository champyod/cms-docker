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
