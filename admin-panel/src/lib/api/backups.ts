import {
  archiveMutationResponseSchema,
  backupArchiveListResponseSchema,
  manualBackupResponseSchema,
  selectiveBackupRequestSchema,
  selectiveBackupResponseSchema,
  type ArchiveListResult,
  type ArchiveMutationResult,
  type BackupListResult,
  type ManualBackupResult,
  type SelectiveBackupResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function listArchives(locationId?: string): Promise<ArchiveListResult> {
  const outcome = await callApi('/api/backups/list', {
    schema: backupArchiveListResponseSchema,
    query: { locationId },
  });
  return outcome.ok
    ? { success: true, archives: outcome.value.archives }
    : { success: false, error: outcome.error };
}

export async function triggerSelectiveBackup(
  tables: string[],
  locationId?: string,
): Promise<SelectiveBackupResult> {
  const parsed = selectiveBackupRequestSchema.safeParse(
    locationId === undefined ? { tables } : { tables, locationId },
  );
  if (!parsed.success) {
    return { success: false, started: false, error: firstIssueMessage(parsed.error), warnings: [] };
  }
  const outcome = await callApi('/api/backups/selective', {
    method: 'POST',
    body: parsed.data,
    schema: selectiveBackupResponseSchema,
  });
  return outcome.ok
    ? {
        success: true,
        started: outcome.value.started,
        message: outcome.value.message,
        warnings: outcome.value.warnings,
      }
    : {
        success: false,
        started: false,
        error: outcome.error,
        warnings: [],
      };
}

export async function deleteArchive(
  name: string,
  locationId?: string,
): Promise<ArchiveMutationResult> {
  const outcome = await callApi(`/api/backups/${encodeURIComponent(name)}`, {
    method: 'DELETE',
    schema: archiveMutationResponseSchema,
    query: { locationId },
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message }
    : { success: false, error: outcome.error };
}

export async function triggerManualBackup(): Promise<ManualBackupResult> {
  const outcome = await callApi('/api/backups/run', {
    method: 'POST',
    schema: manualBackupResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message }
    : { success: false, error: outcome.error };
}

export async function listBackups(): Promise<BackupListResult> {
  const outcome = await callApi('/api/backups/list', {
    schema: backupArchiveListResponseSchema,
  });
  if (!outcome.ok) return { success: false, error: outcome.error };
  return {
    success: true,
    archives: outcome.value.archives.map((archive) => ({
      name: archive.name,
      sizeBytes: archive.sizeBytes,
      modifiedIso: archive.modifiedAt,
    })),
  };
}
