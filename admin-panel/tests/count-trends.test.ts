import { describe, expect, it } from 'vitest';
import { bucketDailyCounts } from '@/lib/count-trends';

const NOW = new Date('2026-11-29T20:00:00+07:00');

describe('bucketDailyCounts', () => {
  it('counts events into one bucket per day, oldest first', () => {
    const series = bucketDailyCounts(
      ['2026-11-27T10:00:00+07:00', '2026-11-27T11:00:00+07:00', '2026-11-29T09:00:00+07:00'],
      { days: 3, now: NOW },
    );
    expect(series).toEqual([2, 0, 1]);
  });

  it('ignores nulls, invalid values and anything outside the window', () => {
    const series = bucketDailyCounts(
      [null, undefined, 'not-a-date', '2026-11-01T10:00:00+07:00', '2026-11-28T10:00:00+07:00'],
      { days: 2, now: NOW },
    );
    expect(series).toEqual([1, 0]);
  });

  it('returns an all-zero window when nothing happened', () => {
    expect(bucketDailyCounts([], { days: 4, now: NOW })).toEqual([0, 0, 0, 0]);
  });
});
