import { z } from 'zod';

export const backupArchiveKindSchema = z.enum(['db', 'volume', 'sql']);

export const backupArchiveSchema = z.object({
  name: z.string(),
  kind: backupArchiveKindSchema,
  relativePath: z.string(),
  sizeBytes: z.number().int(),
  modifiedAt: z.string(),
});

export type BackupArchive = z.infer<typeof backupArchiveSchema>;

export const backupArchiveListResponseSchema = z.object({
  success: z.literal(true),
  archives: z.array(backupArchiveSchema),
});

export const selectiveBackupRequestSchema = z.object({
  tables: z.array(z.string()),
  locationId: z.string().optional(),
});

export const selectiveBackupResponseSchema = z.object({
  success: z.literal(true),
  started: z.boolean(),
  message: z.string().optional(),
  warnings: z.array(z.string()),
});

export const archiveMutationResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export const manualBackupResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export const backupArchiveFileSchema = z.object({
  name: z.string(),
  sizeBytes: z.number().int(),
  modifiedIso: z.string(),
});

export type BackupArchiveFile = z.infer<typeof backupArchiveFileSchema>;

export interface ArchiveListResult {
  success: boolean;
  archives?: readonly BackupArchive[];
  error?: string;
}

export interface SelectiveBackupResult {
  success: boolean;
  started: boolean;
  message?: string;
  error?: string;
  warnings: readonly string[];
}

export interface ArchiveMutationResult {
  success: boolean;
  message?: string;
  error?: string;
}

export interface ManualBackupResult {
  success: boolean;
  message?: string;
  error?: string;
}

export interface BackupListResult {
  success: boolean;
  archives?: readonly BackupArchiveFile[];
  error?: string;
}
