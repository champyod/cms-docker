import { z } from 'zod';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

export const tableDiffRowSchema = z.object({
  table: z.string(),
  archivePresent: z.boolean(),
  archiveRows: z.number().int(),
  liveRows: z.number().int(),
  newEstimate: z.number().int(),
  newEstimateMethod: z.literal('count-difference'),
  updatedEstimate: z.number().int(),
  updatedEstimateMethod: z.literal('archive-pk-sample-projected-to-live'),
  updatedEstimateMeasured: z.boolean(),
});

export type TableDiffRow = z.infer<typeof tableDiffRowSchema>;

export const previewStartRequestSchema = z.object({
  previewId: z.string(),
});

export const previewStartResponseSchema = z.object({
  success: z.literal(true),
  started: z.boolean(),
  message: z.string().optional(),
  warnings: z.array(z.string()),
});

export const previewTablesResponseSchema = z.object({
  success: z.literal(true),
  previewId: z.string(),
  tables: z.array(tableDiffRowSchema),
  failures: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const previewSampleResponseSchema = z.object({
  success: z.literal(true),
  table: z.string(),
  columns: z.array(z.string()),
  rows: z.array(jsonValueSchema),
});

export const previewDeletionResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export const tableStrategySchema = z.enum(['merge', 'overwrite', 'skip']);
export type TableStrategyInput = z.infer<typeof tableStrategySchema>;

export const applyStrategiesSchema = z.record(z.string(), tableStrategySchema);
export type ApplyStrategiesInput = z.infer<typeof applyStrategiesSchema>;

export const uniqueValueConflictSchema = z.object({
  id: z.string(),
  kind: z.literal('unique-value'),
  table: z.string(),
  index: z.string(),
  columns: z.array(z.string()),
  values: z.array(z.string()),
  stagedKey: z.array(z.string()),
  liveKey: z.array(z.string()),
});

export const fkOverwriteConflictSchema = z.object({
  id: z.string(),
  kind: z.literal('fk-overwrite'),
  table: z.string(),
  children: z.array(z.string()),
});

export const accountUsernameConflictSchema = z.object({
  id: z.string(),
  kind: z.literal('account-username'),
  table: z.string(),
  index: z.string(),
  columns: z.array(z.string()),
  pair: z.object({
    username: z.string(),
    stagedId: z.number().int(),
    liveId: z.number().int(),
  }),
});

export const restoreConflictSchema = z.union([
  fkOverwriteConflictSchema,
  uniqueValueConflictSchema,
  accountUsernameConflictSchema,
]);

export type RestoreConflict = z.infer<typeof restoreConflictSchema>;

export const tableValidateReportSchema = z.object({
  table: z.string(),
  strategy: tableStrategySchema,
  liveRows: z.number().int(),
  archiveRows: z.number().int(),
  newEstimate: z.number().int(),
  warnings: z.array(z.string()),
});

export const validateReportSchema = z.object({
  ok: z.boolean(),
  reportId: z.string(),
  generatedAt: z.string(),
  previewId: z.string(),
  stagingSchema: z.string(),
  tableReports: z.array(tableValidateReportSchema),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  conflicts: z.array(restoreConflictSchema),
});

export type ValidateReport = z.infer<typeof validateReportSchema>;

export const validateRequestSchema = z.object({
  strategies: applyStrategiesSchema,
});

export const validateResponseSchema = z.object({
  success: z.literal(true),
  report: validateReportSchema,
});

export const tableApplyStatusSchema = z.enum(['applied', 'skipped', 'failed', 'pending']);

export const tableApplyRecordSchema = z.object({
  table: z.string(),
  strategy: tableStrategySchema,
  status: tableApplyStatusSchema,
  liveBefore: z.number().int().nullable(),
  liveAfter: z.number().int().nullable(),
  merged: z.number().int().nullable(),
  note: z.string().optional(),
});

export type TableApplyRecord = z.infer<typeof tableApplyRecordSchema>;

export const promoteReportSchema = z.object({
  ok: z.boolean(),
  previewId: z.string(),
  reportId: z.string(),
  stagingSchema: z.string(),
  backupEntry: z.string().optional(),
  tableRecords: z.array(tableApplyRecordSchema),
  appliedTables: z.array(z.string()),
  pendingTables: z.array(z.string()),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export type PromoteReport = z.infer<typeof promoteReportSchema>;

export const promoteRequestSchema = z.object({
  strategies: applyStrategiesSchema,
  confirmToken: z.string(),
});

export const promoteResponseSchema = z.object({
  success: z.literal(true),
  report: promoteReportSchema,
});

export const promotePhaseSchema = z.enum(['backup', 'staging', 'applying', 'cleanup']);

export const promoteStatusSchema = z.union([
  z.object({ state: z.literal('waiting') }),
  z.object({ state: z.literal('done'), updatedAt: z.string() }),
  z.object({
    state: z.literal('running'),
    phase: promotePhaseSchema,
    doneTables: z.array(z.string()),
    totalTables: z.number().int(),
    currentTable: z.string().nullable(),
    updatedAt: z.string(),
  }),
]);

export type PromoteStatus = z.infer<typeof promoteStatusSchema>;

export const promoteStatusResponseSchema = z.object({
  success: z.literal(true),
  status: promoteStatusSchema,
});

export const conflictResolutionSchema = z.union([
  z.object({ action: z.literal('keep-live') }),
  z.object({ action: z.literal('take-archive'), toValues: z.array(z.string()) }),
  z.object({
    action: z.literal('autogenerate'),
    column: z.string(),
    value: z.string(),
  }),
]);

export type ConflictResolution =
  | { readonly action: 'keep-live' }
  | { readonly action: 'take-archive'; readonly toValues: readonly string[] }
  | { readonly action: 'autogenerate'; readonly column: string; readonly value: string };

export const resolveConflictRequestSchema = z.object({
  table: z.string(),
  keyValues: z.array(z.string()),
  resolution: conflictResolutionSchema,
});

export const resolveConflictResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export interface PreviewStartResult {
  success: boolean;
  started: boolean;
  message?: string;
  error?: string;
  warnings: readonly string[];
}

export interface PreviewTablesResult {
  success: boolean;
  previewId: string;
  tables: readonly TableDiffRow[];
  failures: readonly string[];
  warnings: readonly string[];
  error?: string;
}

export interface PreviewSampleResult {
  success: boolean;
  table: string;
  columns: readonly string[];
  rows: readonly JsonValue[];
  error?: string;
}

export interface PreviewDeletionResult {
  success: boolean;
  message?: string;
  error?: string;
}

export interface ResolveConflictInput {
  previewId: string;
  table: string;
  keyValues: readonly string[];
  resolution: ConflictResolution;
}

export interface ResolveConflictResult {
  success: boolean;
  message?: string;
  error?: string;
}
