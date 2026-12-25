import { z } from 'zod';

export interface TaskData {
  name: string;
  title: string;
  score_mode?: string;
  feedback_level?: string;
  score_precision?: number | null;
  allowed_languages?: string[];
  submission_format?: string[];
  token_mode?: string;
  token_max_number?: number | null;
  token_min_interval?: number | null;
  token_gen_initial?: number | null;
  token_gen_number?: number | null;
  token_gen_interval?: number | null;
  token_gen_max?: number | null;
  max_submission_number?: number | null;
  max_user_test_number?: number | null;
  min_submission_interval?: number | null;
  min_user_test_interval?: number | null;
  evaluation_throttle_delay_s?: number | null;
}

const nullableInstant = z.string().nullable();
const permissionKeys = z.array(z.string());
const nullableInt = z.number().int().nullable();
const nullableText = z.string().nullable();

export const taskDiagnosticSchema = z.object({
  type: z.enum(['error', 'warning']),
  message: z.string(),
});

export type TaskDiagnostic = z.infer<typeof taskDiagnosticSchema>;

export const taskListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  contest_tasks: z.array(
    z.object({
      contests: z.object({ id: z.number().int(), name: z.string() }),
    }),
  ),
  statements: z.array(z.object({ id: z.number().int() })),
  datasets_datasets_task_idTotasks: z.array(
    z.object({
      id: z.number().int(),
      description: z.string().optional(),
      _count: z.object({ testcases: z.number().int() }).optional(),
    }),
  ),
  _count: z.object({ submissions: z.number().int() }),
  diagnostics: z.array(taskDiagnosticSchema),
});

export const taskListResponseSchema = z.object({
  success: z.literal(true),
  tasks: z.array(taskListRowSchema),
  totalPages: z.number().int(),
  total: z.number().int().optional(),
});

export const taskDetailSummarySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  contest: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  permissionKeys,
});

export const taskDetailSummaryResponseSchema = taskDetailSummarySchema.extend({
  success: z.literal(true),
});

export const taskStatementSummarySchema = z.object({
  id: z.number().int(),
  language: z.string(),
  digest: z.string(),
  filename: z.string(),
  size: nullableInt,
  uploadedAt: nullableInstant,
});

export const taskOverviewTaskSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  score_precision: nullableInt,
  score_mode: z.string(),
  feedback_level: z.string(),
  submissions: z.number().int(),
});

export const taskOverviewResponseSchema = z.object({
  success: z.literal(true),
  task: taskOverviewTaskSchema,
  statements: z.array(taskStatementSummarySchema),
  permissionKeys,
});

export const taskDatasetSummarySchema = z.object({
  id: z.number().int(),
  description: z.string(),
  time_limit: nullableInt,
  memory_limit: nullableText,
  task_type: z.string(),
  score_type: z.string(),
  autojudge: z.boolean(),
  task_type_parameters: z.unknown(),
  score_type_parameters: z.unknown(),
  testcases: z.array(
    z.object({
      id: z.number().int(),
      codename: z.string(),
      public: z.boolean(),
    }),
  ),
});

export const taskDatasetsResponseSchema = z.object({
  success: z.literal(true),
  taskId: z.number().int(),
  activeDatasetId: nullableInt,
  datasets: z.array(taskDatasetSummarySchema),
  permissionKeys,
});

export const taskFilesResponseSchema = z.object({
  success: z.literal(true),
  taskId: z.number().int(),
  attachments: z.array(z.object({ id: z.number().int(), filename: z.string() })),
  permissionKeys,
});

export const taskSettingsRecordSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  score_mode: z.string(),
  feedback_level: z.string(),
  score_precision: nullableInt,
  allowed_languages: z.array(z.string()),
  submission_format: z.array(z.string()),
  token_mode: z.string(),
  token_max_number: nullableInt,
  token_min_interval: nullableText,
  token_gen_initial: nullableInt,
  token_gen_number: nullableInt,
  token_gen_interval: nullableText,
  token_gen_max: nullableInt,
  max_submission_number: nullableInt,
  max_user_test_number: nullableInt,
  min_submission_interval: nullableText,
  min_user_test_interval: nullableText,
  evaluation_throttle_delay_s: nullableInt,
});

export const taskSettingsResponseSchema = z.object({
  success: z.literal(true),
  task: taskSettingsRecordSchema,
  permissionKeys,
});

export type TaskSettingsRecord = z.infer<typeof taskSettingsRecordSchema>;

export const taskCreateResponseSchema = z.object({
  success: z.literal(true),
  id: z.number().int().optional(),
});

export const taskWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const taskBatchAssignRequestSchema = z.object({
  action: z.literal('assign'),
  taskIds: z.array(z.number().int()),
  contestIds: z.array(z.number().int()),
});

export const taskBatchAssignResponseSchema = z.object({
  success: z.literal(true),
  assignedCount: z.number().int().optional(),
  failed: z
    .array(z.object({ id: z.number().int(), reason: z.string().optional() }))
    .optional(),
  contestIds: z.array(z.number().int()).optional(),
});

export type TaskStatementSummary = z.infer<typeof taskStatementSummarySchema>;
export type TaskDatasetSummary = z.infer<typeof taskDatasetSummarySchema>;
export type TaskDetailSummary = Omit<z.infer<typeof taskDetailSummaryResponseSchema>, 'success'>;
export type TaskOverviewData = Omit<z.infer<typeof taskOverviewResponseSchema>, 'success'>;
export type TaskDatasetsData = Omit<z.infer<typeof taskDatasetsResponseSchema>, 'success'>;
export type TaskFilesData = Omit<z.infer<typeof taskFilesResponseSchema>, 'success'>;
export type TaskSettingsData = Omit<z.infer<typeof taskSettingsResponseSchema>, 'success'>;
