import { describe, expect, it } from 'vitest';
import { bucketDailyCounts, openCountSeries } from '@/lib/count-trends';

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

describe('openCountSeries', () => {
  it('counts a row on every day it stays open, not only the day it appeared', () => {
    const series = openCountSeries(
      [{ start: '2026-11-26T10:00:00+07:00', end: null }],
      { days: 4, now: NOW },
    );
    expect(series).toEqual([1, 1, 1, 1]);
  });

  it('stops counting on the day the row resolves', () => {
    const series = openCountSeries(
      [{ start: '2026-11-25T10:00:00+07:00', end: '2026-11-28T10:00:00+07:00' }],
      { days: 4, now: NOW },
    );
    // 26, 27, 28 and 29: resolved on the 28th, so the 28th and 29th no longer count it.
    expect(series).toEqual([1, 1, 0, 0]);
  });

  it('counts several overlapping rows', () => {
    const series = openCountSeries(
      [
        { start: '2026-11-27T10:00:00+07:00', end: null },
        { start: '2026-11-28T10:00:00+07:00', end: '2026-11-29T10:00:00+07:00' },
      ],
      { days: 3, now: NOW },
    );
    expect(series).toEqual([1, 2, 1]);
  });
});
