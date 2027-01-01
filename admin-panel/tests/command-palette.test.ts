import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildNavVisibility,
  filterTeams,
  isNumericQuery,
} from '@/components/palette/palette-data';
import { createSearchScheduler } from '@/components/palette/search-scheduler';
import { visibleRoutes } from '@/lib/navigation/registry';

const ALL_PERMISSIONS: readonly string[] = ['all:all'];

const CONTEST_PERMISSIONS: readonly string[] = ['contest:list', 'submission:list'];

const USER_PERMISSIONS: readonly string[] = ['user:list', 'team:list'];

function paletteRouteIds(permissionKeys: readonly string[]): string[] {
  return visibleRoutes(new Set(permissionKeys), 'palette').map((route) => route.id);
}

describe('buildNavVisibility', () => {
  it('returns closed visibility for missing permissions', () => {
    expect(buildNavVisibility([])).toEqual({
      contests: false,
      tasks: false,
      users: false,
      submissions: false,
    });
  });

  it('grants full visibility through the superadmin bypass', () => {
    const visibility = buildNavVisibility(ALL_PERMISSIONS);
    expect(visibility).toEqual({ contests: true, tasks: true, users: true, submissions: true });
  });

  it('maps granular permissions without the superadmin bypass', () => {
    expect(buildNavVisibility(CONTEST_PERMISSIONS)).toEqual({
      contests: true,
      tasks: false,
      users: false,
      submissions: true,
    });
  });

  it('gates submissions on submission:list or submission:read, not contest:list', () => {
    expect(buildNavVisibility(['contest:list']).submissions).toBe(false);
    expect(buildNavVisibility(['submission:list']).submissions).toBe(true);
    expect(buildNavVisibility(['submission:read']).submissions).toBe(true);
  });
});

describe('palette navigation destinations', () => {
  it('shows the requirement-free routes only when nothing is permitted', () => {
    expect(paletteRouteIds([])).toEqual(['home', 'system.docs', 'system.about']);
  });

  it('shows contest-scoped routes for contest permission only', () => {
    const ids = paletteRouteIds(CONTEST_PERMISSIONS);
    expect(ids).toEqual(
      expect.arrayContaining(['home', 'system.docs', 'contests.list', 'evaluation.submissions']),
    );
    expect(ids).not.toContain('tasks.list');
    expect(ids).not.toContain('people.users');
    expect(ids).not.toContain('people.teams');
  });

  it('shows user-scoped routes for user permission', () => {
    const ids = paletteRouteIds(USER_PERMISSIONS);
    expect(ids).toEqual(expect.arrayContaining(['people.users', 'people.teams']));
    expect(ids).not.toContain('contests.list');
  });

  it('shows every permitted route for superadmin', () => {
    expect(paletteRouteIds(ALL_PERMISSIONS)).toEqual(
      visibleRoutes(new Set(ALL_PERMISSIONS), 'palette').map((route) => route.id),
    );
  });

  it('keeps Admins and Groups independently gated', () => {
    expect(paletteRouteIds(['admin:list', 'admin:read'])).toContain('administration.admins');
    expect(paletteRouteIds(['admin:list', 'admin:read'])).not.toContain('administration.groups');
    expect(paletteRouteIds(['group:list', 'group:read', 'permission:read'])).toContain('administration.groups');
    expect(paletteRouteIds(['group:list', 'group:read', 'permission:read'])).not.toContain('administration.admins');
  });

  it('hides the Administration group without either list key', () => {
    const ids = paletteRouteIds(['audit:list', 'audit:read', 'appearance:read', 'appearance:list']);
    expect(ids).toContain('administration.audit');
    expect(ids).not.toContain('administration.admins');
    expect(ids).not.toContain('administration.groups');
  });
});

describe('isNumericQuery', () => {
  it('accepts digit-only queries including surrounding whitespace', () => {
    expect(isNumericQuery('123')).toBe(true);
    expect(isNumericQuery(' 42 ')).toBe(true);
  });

  it('rejects mixed or empty queries', () => {
    expect(isNumericQuery('12a')).toBe(false);
    expect(isNumericQuery('')).toBe(false);
    expect(isNumericQuery('task')).toBe(false);
  });
});

describe('filterTeams', () => {
  const teams = [
    { id: 1, code: 'THA01', name: 'Bangkok Bears' },
    { id: 2, code: 'SGP02', name: 'Singapore Sharks' },
  ];

  it('matches team names case-insensitively', () => {
    expect(filterTeams(teams, 'bears')).toEqual([teams[0]]);
  });

  it('matches team codes case-insensitively', () => {
    expect(filterTeams(teams, 'sgp')).toEqual([teams[1]]);
  });

  it('returns nothing for blank or unmatched queries', () => {
    expect(filterTeams(teams, '')).toEqual([]);
    expect(filterTeams(teams, '   ')).toEqual([]);
    expect(filterTeams(teams, 'tokyo')).toEqual([]);
  });
});

describe('createSearchScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the scheduled search exactly once after the debounce delay', () => {
    const scheduler = createSearchScheduler(250);
    const run = vi.fn<(signal: AbortSignal) => void>();

    scheduler.schedule(run);
    vi.advanceTimersByTime(249);
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].aborted).toBe(false);
  });

  it('drops a pending search when a newer one is scheduled', () => {
    const scheduler = createSearchScheduler(250);
    const firstRun = vi.fn<(signal: AbortSignal) => void>();
    const secondRun = vi.fn<(signal: AbortSignal) => void>();

    scheduler.schedule(firstRun);
    vi.advanceTimersByTime(100);
    scheduler.schedule(secondRun);

    vi.advanceTimersByTime(250);
    expect(firstRun).not.toHaveBeenCalled();
    expect(secondRun).toHaveBeenCalledTimes(1);
  });

  it('aborts the previous signal once a newer search supersedes it', () => {
    const scheduler = createSearchScheduler(250);
    const firstRun = vi.fn<(signal: AbortSignal) => void>();

    scheduler.schedule(firstRun);
    vi.advanceTimersByTime(250);
    scheduler.schedule(vi.fn<(signal: AbortSignal) => void>());

    expect(firstRun).toHaveBeenCalledTimes(1);
    expect(firstRun.mock.calls[0][0].aborted).toBe(true);
  });

  it('cancel prevents the run and clears the pending timer', () => {
    const scheduler = createSearchScheduler(250);
    const run = vi.fn<(signal: AbortSignal) => void>();

    scheduler.schedule(run);
    scheduler.cancel();
    vi.advanceTimersByTime(1000);

    expect(run).not.toHaveBeenCalled();
  });
});
