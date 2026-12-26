import { z } from 'zod';

export const submissionHistoryEntrySchema = z.object({
  id: z.string(),
  actor_id: z.number().int().nullable(),
  actor_name: z.string().nullable(),
  timestamp: z.string(),
  verb: z.string(),
  result: z.string(),
  reason: z.string().nullable(),
  before_values: z.unknown(),
  after_values: z.unknown(),
});

export type SubmissionHistoryEntry = z.infer<typeof submissionHistoryEntrySchema>;

export const submissionHistoryResponseSchema = z.object({
  success: z.literal(true),
  data: z.array(submissionHistoryEntrySchema),
});

export type SubmissionHistoryResult =
  | { success: true; data: SubmissionHistoryEntry[] }
  | { success: false; error?: string };

export const auditLogRowSchema = z.object({
  id: z.string(),
  actor_id: z.number().int().nullable(),
  actor_name: z.string().nullable(),
  timestamp: z.string(),
  verb: z.string(),
  entity: z.string(),
  entity_id: z.string().nullable(),
  entity_name: z.string().nullable(),
  ip: z.string().nullable(),
  result: z.string(),
  reason: z.string().nullable(),
});

export type AuditLogRow = z.infer<typeof auditLogRowSchema>;

export const auditDetailRowSchema = auditLogRowSchema.extend({
  before_values: z.unknown(),
  after_values: z.unknown(),
  session_id: z.string().nullable(),
  entry_hash: z.string().nullable(),
  prev_hash: z.string().nullable(),
});

export type AuditDetailRow = z.infer<typeof auditDetailRowSchema>;

export const auditLogDataSchema = z.object({
  entries: z.array(auditLogRowSchema),
  total: z.number().int(),
  totalPages: z.number().int(),
});

export const auditLogResponseSchema = z.object({
  success: z.literal(true),
  data: auditLogDataSchema,
});

export type AuditLogResult =
  | { success: true; data: { entries: AuditLogRow[]; total: number; totalPages: number } }
  | { success: false; error: string };

export const auditDetailResponseSchema = z.object({
  success: z.literal(true),
  data: auditDetailRowSchema,
});

export type AuditDetailResult =
  | { success: true; data: AuditDetailRow }
  | { success: false; error: string };

export const auditEntitiesResponseSchema = z.object({
  success: z.literal(true),
  data: z.array(z.string()),
});

export const auditExportFiltersSchema = z.object({
  actorId: z.string().optional(),
  entity: z.string().optional(),
  verb: z.string().optional(),
  result: z.string().optional(),
  ip: z.string().optional(),
  showViews: z.boolean().optional(),
  search: z.string().optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
});

export type AuditExportFilters = z.infer<typeof auditExportFiltersSchema>;

export const auditExportResponseSchema = z.object({
  success: z.literal(true),
  csv: z.string(),
  rowCount: z.number().int(),
});

export type AuditExportResult =
  | { success: true; csv: string; rowCount: number }
  | { success: false; error: string };
