import { describe, expect, it } from 'vitest';
import {
  archiveKind,
  capArchives,
  isArchiveName,
  sortNewestFirst,
} from '@/lib/backup-archives';
import type { BackupArchive } from '@/lib/backup-archives';

const DUMP_NAME = 'cmsdb-20260101-120000.dump';
const TARBALL_NAME = 'cms-data-20260101-120000.tar.gz';
const SQL_NAME = 'cmsdb-20260101-120000.sql.gz';

function archiveAt(name: string, modifiedAt: string): BackupArchive {
  return { name, kind: archiveKind(name) ?? 'db', relativePath: name, sizeBytes: 1, modifiedAt };
}

describe('isArchiveName', () => {
  it('accepts the three artifact shapes the backup script writes', () => {
    expect([DUMP_NAME, TARBALL_NAME, SQL_NAME].every(isArchiveName)).toBe(true);
  });

  it('rejects every name that carries a path separator', () => {
    for (const name of ['../x', '../../etc/passwd.dump', '/etc/passwd.dump', 'db/cmsdb-1.dump', '..', './x.dump']) {
      expect(isArchiveName(name), name).toBe(false);
    }
  });

  it('rejects sidecars, manifests and names the script never produces', () => {
    for (const name of [`${DUMP_NAME}.sha256`, `${TARBALL_NAME}.sha256`, 'manifest.json', 'cms db.dump', '', 'x.dumpz', 'x.gnupg']) {
      expect(isArchiveName(name), name).toBe(false);
    }
  });
});

describe('archiveKind', () => {
  it('maps each artifact extension to its kind', () => {
    expect(archiveKind(DUMP_NAME)).toBe('db');
    expect(archiveKind(TARBALL_NAME)).toBe('volume');
    expect(archiveKind(SQL_NAME)).toBe('sql');
  });

  it('returns null for anything outside the allowlist', () => {
    expect(archiveKind('manifest.json')).toBeNull();
  });
});

describe('sortNewestFirst and capArchives', () => {
  it('orders by mtime, newest first', () => {
    const sorted = sortNewestFirst([archiveAt('old.dump', '2026-01-01T00:00:00.000Z'), archiveAt('new.dump', '2026-02-01T00:00:00.000Z')]);
    expect(sorted.map((archive) => archive.name)).toEqual(['new.dump', 'old.dump']);
  });

  it('breaks an mtime tie by name so the order never depends on input order', () => {
    const tie = '2026-01-01T00:00:00.000Z';
    const sorted = sortNewestFirst([archiveAt('b.dump', tie), archiveAt('a.dump', tie)]);
    expect(sorted.map((archive) => archive.name)).toEqual(['b.dump', 'a.dump']);
  });

  it('does not mutate its input', () => {
    const archives = [archiveAt('old.dump', '2026-01-01T00:00:00.000Z'), archiveAt('new.dump', '2026-02-01T00:00:00.000Z')];
    sortNewestFirst(archives);
    expect(archives.map((archive) => archive.name)).toEqual(['old.dump', 'new.dump']);
  });

  it('caps at 200 archives and drops the oldest beyond it', () => {
    const many = Array.from({ length: 205 }, (_, index) => archiveAt(`dump-${index}.dump`, new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString()));
    const capped = capArchives(many);
    expect(capped).toHaveLength(200);
    expect(capped[0]?.name).toBe('dump-204.dump');
    expect(capped.at(-1)?.name).toBe('dump-5.dump');
  });

  it('returns nothing for a limit of zero', () => {
    expect(capArchives([archiveAt('a.dump', '2026-01-01T00:00:00.000Z')], 0)).toEqual([]);
  });
});
