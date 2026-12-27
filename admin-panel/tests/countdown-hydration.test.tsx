// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContestCountdownClock } from '@/components/contests/contest-detail/ContestCountdownClock';
import { CountdownZoneClock } from '@/components/contests/contest-detail/CountdownZoneClock';
import { useCountdownTiming } from '@/components/contests/contest-detail/useContestCountdown';
import type { ContestCountdownData } from '@/lib/api/contracts';

const SERVER_NOW_MS = Date.parse('2026-10-10T11:59:59.400Z');
const STOP_MS = Date.parse('2026-10-10T13:00:00.000Z');

const TIMING: ContestCountdownData = {
  id: 3,
  name: 'Autumn Open 2026',
  start: '2026-10-10T10:00:00.000Z',
  stop: '2026-10-10T13:00:00.000Z',
  analysis_start: null,
  analysis_stop: null,
  timezone: 'UTC',
};

function ClockProbe({ initialNowMs }: { initialNowMs: number }) {
  const { now } = useCountdownTiming(TIMING, initialNowMs);
  return (
    <>
      <CountdownZoneClock now={now} timezone="UTC" />
      <ContestCountdownClock remainingMs={STOP_MS - now.getTime()} />
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('countdown hydration determinism', () => {
  it('renders identical clock markup across a second boundary from one server timestamp', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T12:00:05.900Z'));
    const beforeBoundary = renderToStaticMarkup(<ClockProbe initialNowMs={SERVER_NOW_MS} />);
    vi.setSystemTime(new Date('2026-10-10T12:00:06.150Z'));
    const afterBoundary = renderToStaticMarkup(<ClockProbe initialNowMs={SERVER_NOW_MS} />);

    expect(afterBoundary).toBe(beforeBoundary);
    // The server instant drives the first paint: 11:59 on the zone clock and 01:00:00 remaining.
    expect(beforeBoundary).toContain('11:59');
    expect(beforeBoundary).toContain('data-units="3"');
  });

  it('takes over the live clock after mount and ticks once per second', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(SERVER_NOW_MS + 500));
    const { result } = renderHook(() => useCountdownTiming(TIMING, SERVER_NOW_MS));

    // The first client render keeps the server reading until the mounted tick takes over.
    expect(result.current.now.getTime()).toBe(SERVER_NOW_MS);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(result.current.now.getTime()).toBe(SERVER_NOW_MS + 500);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.now.getTime()).toBe(SERVER_NOW_MS + 1500);
  });
});
