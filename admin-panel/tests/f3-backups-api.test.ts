import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deleteArchive,
  listArchives,
  listBackups,
  triggerManualBackup,
  triggerSelectiveBackup,
} from '@/lib/api/backups';

const ARCHIVE = {
  name: 'db-1.sql',
  kind: 'sql',
  relativePath: 'db/db-1.sql',
  sizeBytes: 2048,
  modifiedAt: '2026-09-01T10:00:00.000Z',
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

describe('the backups client endpoints', () => {
  it('lists archives with an optional location and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, archives: [ARCHIVE] }))
      .mockResolvedValueOnce(reply({ success: true, archives: [ARCHIVE] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await listArchives()).toEqual({ success: true, archives: [ARCHIVE] });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backups/list');
    expect(await listArchives('offsite')).toEqual({ success: true, archives: [ARCHIVE] });
    expect(fetchStub.mock.calls[1][0]).toBe('/api/backups/list?locationId=offsite');
    expect(await listArchives()).toEqual({ success: false, error: 'Forbidden' });
  });

  it('triggers a selective backup with the tables and optional location', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, started: true, message: 'Selective backup started.', warnings: ['large objects'] }),
      )
      .mockResolvedValueOnce(reply({ success: true, started: true, warnings: [] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'No tables selected.' }, 400));

    expect(await triggerSelectiveBackup(['contests', 'tasks'])).toEqual({
      success: true,
      started: true,
      message: 'Selective backup started.',
      warnings: ['large objects'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backups/selective');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      tables: ['contests', 'tasks'],
    });

    expect(await triggerSelectiveBackup(['contests'], 'offsite')).toEqual({
      success: true,
      started: true,
      message: undefined,
      warnings: [],
    });
    expect(JSON.parse(String((fetchStub.mock.calls[1][1] as RequestInit).body))).toEqual({
      tables: ['contests'],
      locationId: 'offsite',
    });

    expect(await triggerSelectiveBackup(['contests'])).toEqual({
      success: false,
      started: false,
      error: 'No tables selected.',
      warnings: [],
    });
  });

  it('deletes an archive by encoded name with the location query', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Deleted archive db 1.sql.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Archive not found' }, 404));

    expect(await deleteArchive('db 1.sql', 'offsite')).toEqual({
      success: true,
      message: 'Deleted archive db 1.sql.',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backups/db%201.sql?locationId=offsite');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
    expect(await deleteArchive('db 1.sql')).toEqual({
      success: false,
      error: 'Archive not found',
    });
  });

  it('starts a manual backup and maps the maintenance archive list', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Backup process started in background.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'docker missing' }, 500))
      .mockResolvedValueOnce(reply({ success: true, archives: [ARCHIVE] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await triggerManualBackup()).toEqual({
      success: true,
      message: 'Backup process started in background.',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/backups/run');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(await triggerManualBackup()).toEqual({ success: false, error: 'docker missing' });

    expect(await listBackups()).toEqual({
      success: true,
      archives: [{ name: 'db-1.sql', sizeBytes: 2048, modifiedIso: '2026-09-01T10:00:00.000Z' }],
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/backups/list');
    expect(await listBackups()).toEqual({ success: false, error: 'Forbidden' });
  });
});
