import { describe, expect, it } from 'vitest';

import { buildDayBuckets, DASHBOARD_DAY_WINDOW } from '@/lib/dashboard-day-window';

/** A fixed "today" at local midnight, so the assertions do not move with the clock. */
const TODAY = new Date(2026, 10, 27, 0, 0, 0, 0);

function midnight(daysBefore: number): Date {
  const day = new Date(TODAY);
  day.setDate(day.getDate() - daysBefore);
  return day;
}

describe('buildDayBuckets', () => {
  it('returns one bucket per day in the window, newest last', () => {
    const buckets = buildDayBuckets(new Map(), TODAY);
    expect(buckets).toHaveLength(DASHBOARD_DAY_WINDOW);
    expect(buckets.at(-1)?.label).toBe('27');
    expect(buckets[0]?.label).toBe(String(midnight(DASHBOARD_DAY_WINDOW - 1).getDate()));
  });

  it('keeps a day with no rows as a zero, so silence is drawn as silence', () => {
    // Only one day in the window has counts; every other bucket must still exist, at zero.
    const counted = new Map<number, number>([[midnight(3).getTime(), 9]]);
    const buckets = buildDayBuckets(counted, TODAY);
    expect(buckets).toHaveLength(DASHBOARD_DAY_WINDOW);
    expect(buckets.filter((bucket) => bucket.value === 9)).toHaveLength(1);
    expect(buckets.filter((bucket) => bucket.value === 0)).toHaveLength(DASHBOARD_DAY_WINDOW - 1);
  });

  it('places a count on its own day, not on the first bar', () => {
    const counted = new Map<number, number>([[midnight(0).getTime(), 7]]);
    const buckets = buildDayBuckets(counted, TODAY);
    expect(buckets.at(-1)?.value).toBe(7);
    expect(buckets[0]?.value).toBe(0);
  });

  it('ignores a count that falls outside the window', () => {
    const counted = new Map<number, number>([[midnight(DASHBOARD_DAY_WINDOW + 5).getTime(), 40]]);
    const buckets = buildDayBuckets(counted, TODAY);
    expect(buckets.every((bucket) => bucket.value === 0)).toBe(true);
  });
});
