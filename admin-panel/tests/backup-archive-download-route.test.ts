import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyApiPermission: vi.fn(),
  resolveArchivePath: vi.fn(),
  openAsBlob: vi.fn(),
}));

vi.mock('@/lib/api-utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-utils')>('@/lib/api-utils');
  return { ...actual, verifyApiPermission: mocks.verifyApiPermission };
});
vi.mock('@/lib/backup-archives', async () => {
  const actual = await vi.importActual<typeof import('@/lib/backup-archives')>('@/lib/backup-archives');
  return { ...actual, resolveArchivePath: mocks.resolveArchivePath };
});
vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...actual, openAsBlob: mocks.openAsBlob };
});

import { GET as downloadArchive } from '@/app/api/backups/[name]/route';

const ARCHIVE_NAME = 'cms-20260101.dump';
const ARCHIVE_PATH = `/srv/cms/backups/db/${ARCHIVE_NAME}`;
const ATTACHMENT = new Blob([new Uint8Array(4)]);

function downloadRequest(): NextRequest {
  return new NextRequest(`http://localhost/api/backups/${ARCHIVE_NAME}`, { method: 'GET' });
}

function routeContext(): { params: Promise<{ name: string }> } {
  return { params: Promise.resolve({ name: ARCHIVE_NAME }) };
}

function forbidden(): NextResponse {
  return NextResponse.json({ error: 'Forbidden: Missing backup:create permission' }, { status: 403 });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifyApiPermission.mockResolvedValue({ authorized: true, session: { userId: '1' } });
  mocks.resolveArchivePath.mockResolvedValue(ARCHIVE_PATH);
  mocks.openAsBlob.mockResolvedValue(ATTACHMENT);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('GET /api/backups/[name]', () => {
  it('asks for backup:create, the same key the full-dump export route requires', async () => {
    await downloadArchive(downloadRequest(), routeContext());

    expect(mocks.verifyApiPermission.mock.calls).toEqual([['backup:create']]);
  });

  it('answers 403 without resolving a path or opening a blob when the key is missing', async () => {
    mocks.verifyApiPermission.mockResolvedValue({ authorized: false, response: forbidden() });

    const response = await downloadArchive(downloadRequest(), routeContext());

    expect(response.status).toBe(403);
    expect(mocks.resolveArchivePath).not.toHaveBeenCalled();
    expect(mocks.openAsBlob).not.toHaveBeenCalled();
  });

  it('answers 404 for an authorized request naming an archive that does not exist', async () => {
    mocks.resolveArchivePath.mockResolvedValue(null);

    const response = await downloadArchive(downloadRequest(), routeContext());

    expect(response.status).toBe(404);
    expect(mocks.openAsBlob).not.toHaveBeenCalled();
  });

  it('streams the resolved archive as an attachment for an authorized request', async () => {
    const response = await downloadArchive(downloadRequest(), routeContext());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="${ARCHIVE_NAME}"`);
    expect(mocks.openAsBlob).toHaveBeenCalledWith(ARCHIVE_PATH);
  });
});
