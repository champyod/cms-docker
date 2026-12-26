import { z } from 'zod';

export const backupScheduleSchema = z.object({
  id: z.string(),
  name: z.string(),
  tables: z.array(z.string()),
  intervalMins: z.number().int(),
  enabled: z.boolean(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  locationId: z.string().nullable(),
});

export type BackupSchedule = z.infer<typeof backupScheduleSchema>;

export const backupRunSchema = z.object({
  id: z.string(),
  scheduleId: z.string().nullable(),
  kind: z.string(),
  tables: z.array(z.string()),
  status: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  message: z.string().nullable(),
  manifestTs: z.string().nullable(),
});

export type BackupRun = z.infer<typeof backupRunSchema>;

export const backupLocationOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
});

export type BackupLocationOption = z.infer<typeof backupLocationOptionSchema>;

export const scheduleInputSchema = z.object({
  name: z.string(),
  tables: z.array(z.string()),
  intervalMins: z.number().int(),
  locationId: z.string().nullable().optional(),
});

export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

export const scheduleUpdateSchema = z.object({
  name: z.string().optional(),
  tables: z.array(z.string()).optional(),
  intervalMins: z.number().int().optional(),
  enabled: z.boolean().optional(),
  locationId: z.string().nullable().optional(),
});

export type ScheduleUpdate = z.infer<typeof scheduleUpdateSchema>;

export const scheduleListResponseSchema = z.object({
  success: z.literal(true),
  schedules: z.array(backupScheduleSchema),
});

export const backupRunListResponseSchema = z.object({
  success: z.literal(true),
  runs: z.array(backupRunSchema),
});

export const backupLocationOptionsResponseSchema = z.object({
  success: z.literal(true),
  options: z.array(backupLocationOptionSchema),
  defaultId: z.string().optional(),
});

export const scheduleMutationResponseSchema = z.object({
  success: z.literal(true),
  schedule: backupScheduleSchema.optional(),
  message: z.string().optional(),
  warnings: z.array(z.string()).optional(),
});

export const scheduleSettleRequestSchema = z.object({
  note: z.string().optional(),
});

export interface ScheduleMutationResult {
  success: boolean;
  schedule?: BackupSchedule;
  message?: string;
  warnings?: readonly string[];
  error?: string;
}

export interface ScheduleListResult {
  success: boolean;
  schedules?: readonly BackupSchedule[];
  error?: string;
}

export interface RunListResult {
  success: boolean;
  runs?: readonly BackupRun[];
  error?: string;
}

export interface LocationOptionsResult {
  success: boolean;
  options?: readonly BackupLocationOption[];
  defaultId?: string;
  error?: string;
}
