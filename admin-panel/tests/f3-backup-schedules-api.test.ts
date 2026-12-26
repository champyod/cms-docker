import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSchedule,
  deleteSchedule,
  listBackupLocationOptions,
  listRuns,
  listSchedules,
  settleRun,
  toggleSchedule,
  updateSchedule,
} from '@/lib/api/schedules';

const SCHEDULE = {
  id: 's1',
  name: 'nightly',
  tables: ['contests', 'tasks'],
  intervalMins: 1440,
  enabled: true,
  lastRunAt: null,
  nextRunAt: '2026-09-02T00:00:00.000Z',
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  locationId: null,
};

const RUN = {
  id: 'r1',
  scheduleId: 's1',
  kind: 'scheduled',
  tables: ['contests'],
  status: 'ok',
  startedAt: '2026-09-01T00:00:00.000Z',
  finishedAt: '2026-09-01T00:05:00.000Z',
  message: null,
  manifestTs: '2026-09-01T00:00:00.000Z',
};

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('the backup schedules client endpoints', () => {
  it('lists schedules and location options with failure mapping', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, schedules: [SCHEDULE] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(
        reply({ success: true, options: [{ id: 'local', label: 'Local' }], defaultId: 'local' }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Location read failed' }, 500));

    expect(await listSchedules()).toEqual({ success: true, schedules: [SCHEDULE] });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backup-schedules');
    expect(await listSchedules()).toEqual({ success: false, error: 'Forbidden' });

    expect(await listBackupLocationOptions()).toEqual({
      success: true,
      options: [{ id: 'local', label: 'Local' }],
      defaultId: 'local',
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/backup-locations');
    expect(await listBackupLocationOptions()).toEqual({
      success: false,
      error: 'Location read failed',
    });
  });

  it('creates and updates a schedule with the expected bodies', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, schedule: SCHEDULE, warnings: ['later'] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid interval' }, 400))
      .mockResolvedValueOnce(reply({ success: true, schedule: { ...SCHEDULE, enabled: false } }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Schedule not found' }, 404));

    expect(
      await createSchedule({
        name: 'nightly',
        tables: ['contests', 'tasks'],
        intervalMins: 1440,
        locationId: null,
      }),
    ).toEqual({
      success: true,
      schedule: SCHEDULE,
      message: undefined,
      warnings: ['later'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backup-schedules');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      name: 'nightly',
      tables: ['contests', 'tasks'],
      intervalMins: 1440,
      locationId: null,
    });
    expect(
      await createSchedule({ name: 'nightly', tables: [], intervalMins: 0, locationId: null }),
    ).toEqual({ success: false, error: 'Invalid interval' });

    expect(await updateSchedule('s1', { enabled: false })).toEqual({
      success: true,
      schedule: { ...SCHEDULE, enabled: false },
      message: undefined,
      warnings: undefined,
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/backup-schedules/s1');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      enabled: false,
    });
    expect(await updateSchedule('s1', { enabled: true })).toEqual({
      success: false,
      error: 'Schedule not found',
    });
  });

  it('toggles and deletes a schedule', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, schedule: { ...SCHEDULE, enabled: false } }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Schedule not found' }, 404))
      .mockResolvedValueOnce(reply({ success: true, message: 'Deleted schedule nightly.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await toggleSchedule('s1')).toEqual({
      success: true,
      schedule: { ...SCHEDULE, enabled: false },
      message: undefined,
      warnings: undefined,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backup-schedules/s1/toggle');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(await toggleSchedule('s1')).toEqual({ success: false, error: 'Schedule not found' });

    expect(await deleteSchedule('s1')).toEqual({
      success: true,
      schedule: undefined,
      message: 'Deleted schedule nightly.',
      warnings: undefined,
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/backup-schedules/s1');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('DELETE');
    expect(await deleteSchedule('s1')).toEqual({ success: false, error: 'Forbidden' });
  });

  it('lists runs and settles a run', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, runs: [RUN] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, message: 'Settled run r1.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Run not found' }, 404));

    expect(await listRuns(10)).toEqual({ success: true, runs: [RUN] });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backup-schedules/runs?limit=10');
    expect(await listRuns()).toEqual({ success: false, error: 'Forbidden' });

    expect(await settleRun('r1', 'checked')).toEqual({
      success: true,
      schedule: undefined,
      message: 'Settled run r1.',
      warnings: undefined,
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/backup-schedules/runs/r1/settle');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      note: 'checked',
    });
    expect(await settleRun('r1')).toEqual({ success: false, error: 'Run not found' });
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({});
  });
});
