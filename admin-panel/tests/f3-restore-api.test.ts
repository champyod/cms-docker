import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deletePreview,
  getPreviewTables,
  getPromoteStatus,
  getSampleRows,
  promotePreview,
  resolvePreviewConflict,
  startPreview,
  validatePromote,
} from '@/lib/api/restore';

const ROW = {
  table: 'contests',
  archivePresent: true,
  archiveRows: 10,
  liveRows: 4,
  newEstimate: 6,
  newEstimateMethod: 'count-difference',
  updatedEstimate: 2,
  updatedEstimateMethod: 'archive-pk-sample-projected-to-live',
  updatedEstimateMeasured: true,
};

const CONFLICT = {
  id: 'unique:participations',
  kind: 'unique-value',
  table: 'participations',
  index: 'participations_contest_user',
  columns: ['contest_id', 'user_id'],
  values: ['3', '17'],
  stagedKey: ['5'],
  liveKey: ['9'],
};

const VALIDATE_REPORT = {
  ok: false,
  reportId: 'restore_staging_abc12345_1756720800000',
  generatedAt: '2026-09-01T10:00:00.000Z',
  previewId: 'abc12345',
  stagingSchema: 'restore_staging_abc12345',
  tableReports: [
    { table: 'contests', strategy: 'merge', liveRows: 4, archiveRows: 10, newEstimate: 6, warnings: [] },
  ],
  errors: [],
  warnings: [],
  conflicts: [CONFLICT],
};

const PROMOTE_REPORT = {
  ok: true,
  previewId: 'abc12345',
  reportId: VALIDATE_REPORT.reportId,
  stagingSchema: 'restore_staging_abc12345',
  backupEntry: 'full:2026-09-01T10:00:00.000Z',
  tableRecords: [
    { table: 'contests', strategy: 'merge', status: 'applied', liveBefore: 4, liveAfter: 10, merged: 10 },
  ],
  appliedTables: ['contests'],
  pendingTables: [],
  errors: [],
  warnings: [],
};

const STATUS = {
  state: 'running',
  phase: 'applying',
  doneTables: ['contests'],
  totalTables: 2,
  currentTable: 'tasks',
  updatedAt: '2026-09-01T10:01:00.000Z',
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

describe('the restore client endpoints', () => {
  it('starts a preview and reports refusal in the old result shape', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, started: true, message: 'Preview started.', warnings: ['admins remap'] }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'No quarantined dump for preview abc12345.' }, 400));

    expect(await startPreview('abc12345')).toEqual({
      success: true,
      started: true,
      message: 'Preview started.',
      warnings: ['admins remap'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/preview');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      previewId: 'abc12345',
    });
    expect(await startPreview('abc12345')).toEqual({
      success: false,
      started: false,
      error: 'No quarantined dump for preview abc12345.',
      warnings: [],
    });
  });

  it('reads the preview tables and sample rows, with failure shapes', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({
          success: true,
          previewId: 'abc12345',
          tables: [ROW],
          failures: ['participations'],
          warnings: ['large objects'],
        }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Scratch container gone' }, 500))
      .mockResolvedValueOnce(
        reply({ success: true, table: 'contests', columns: ['id', 'name'], rows: [[1, 'Autumn']] }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Unknown preview id.' }, 400));

    expect(await getPreviewTables('abc12345')).toEqual({
      success: true,
      previewId: 'abc12345',
      tables: [ROW],
      failures: ['participations'],
      warnings: ['large objects'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/preview/abc12345/tables');
    expect(await getPreviewTables('abc12345')).toEqual({
      success: false,
      previewId: 'abc12345',
      tables: [],
      failures: [],
      warnings: [],
      error: 'Scratch container gone',
    });

    expect(await getSampleRows('abc12345', 'contests', 10)).toEqual({
      success: true,
      table: 'contests',
      columns: ['id', 'name'],
      rows: [[1, 'Autumn']],
    });
    expect(fetchStub.mock.calls[2][0]).toBe(
      '/api/restore/preview/abc12345/samples?table=contests&limit=10',
    );
    expect(await getSampleRows('abc12345', 'contests')).toEqual({
      success: false,
      table: 'contests',
      columns: [],
      rows: [],
      error: 'Unknown preview id.',
    });
  });

  it('deletes a preview', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Removed preview abc12345.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Preview busy' }, 409));

    expect(await deletePreview('abc12345')).toEqual({
      success: true,
      message: 'Removed preview abc12345.',
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/preview/abc12345');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
    expect(await deletePreview('abc12345')).toEqual({ success: false, error: 'Preview busy' });
  });

  it('validates and promotes with the strategies and confirmation token', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, report: VALIDATE_REPORT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, report: PROMOTE_REPORT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Token expired' }, 409));

    expect(await validatePromote('abc12345', { contests: 'merge', tasks: 'skip' })).toEqual(
      VALIDATE_REPORT,
    );
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/abc12345/validate');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      strategies: { contests: 'merge', tasks: 'skip' },
    });
    await expect(validatePromote('abc12345', { contests: 'merge' })).resolves.toMatchObject({
      ok: false,
      previewId: 'abc12345',
      errors: ['Forbidden'],
      conflicts: [],
    });

    expect(
      await promotePreview('abc12345', { contests: 'merge' }, VALIDATE_REPORT.reportId),
    ).toEqual(PROMOTE_REPORT);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/restore/abc12345/promote');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      strategies: { contests: 'merge' },
      confirmToken: VALIDATE_REPORT.reportId,
    });
    await expect(
      promotePreview('abc12345', { contests: 'merge' }, 'token'),
    ).resolves.toMatchObject({
      ok: false,
      previewId: 'abc12345',
      reportId: 'token',
      errors: ['Token expired'],
    });
  });

  it('reads promote status and rejects a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, status: STATUS }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getPromoteStatus('abc12345', 'report-1')).toEqual(STATUS);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/abc12345/status?reportId=report-1');
    await expect(getPromoteStatus('abc12345', 'report-1')).rejects.toThrow('Forbidden');
  });

  it('resolves one conflict on the preview scratch copy', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Resolved participations row.' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'The live row key is incomplete.' }, 400));

    expect(
      await resolvePreviewConflict({
        previewId: 'abc12345',
        table: 'participations',
        keyValues: ['5'],
        resolution: { action: 'take-archive', toValues: ['9'] },
      }),
    ).toEqual({ success: true, message: 'Resolved participations row.' });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/restore/abc12345/resolve');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      table: 'participations',
      keyValues: ['5'],
      resolution: { action: 'take-archive', toValues: ['9'] },
    });
    expect(
      await resolvePreviewConflict({
        previewId: 'abc12345',
        table: 'admins',
        keyValues: ['1'],
        resolution: { action: 'autogenerate', column: 'username', value: 'admin2' },
      }),
    ).toEqual({ success: false, error: 'The live row key is incomplete.' });
  });
});
