/** How many trailing days the dashboard's chart covers. */
export const DASHBOARD_DAY_WINDOW = 14;

export interface SubmissionBucket {
  /** The day, as the calendar label a reader sees, e.g. "27". */
  readonly label: string;
  readonly value: number;
}

/**
 * Lays the counted days onto a fixed window ending today, oldest first.
 *
 * Why the days are filled here rather than taken from the query: a day with no submissions has no
 * row to return, and a series that omits it draws a shape across a gap that was real silence.
 */
export function buildDayBuckets(
  counted: ReadonlyMap<number, number>,
  today: Date,
): readonly SubmissionBucket[] {
  const buckets: SubmissionBucket[] = [];
  for (let offset = DASHBOARD_DAY_WINDOW - 1; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setDate(day.getDate() - offset);
    buckets.push({ label: String(day.getDate()), value: counted.get(day.getTime()) ?? 0 });
  }
  return buckets;
}
