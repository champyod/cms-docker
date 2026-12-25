import { z } from 'zod';

const nullableText = z.string().nullable();

export const SUBMISSION_JUDGING_PHASES = [
  'judging',
  'compiling',
  'compilation-failed',
  'evaluating',
  'scoring',
  'done',
] as const;

export const submissionJudgingPhaseSchema = z.enum(SUBMISSION_JUDGING_PHASES);
export type SubmissionJudgingPhase = z.infer<typeof submissionJudgingPhaseSchema>;

export const submissionJudgingStateSchema = z.object({
  phase: submissionJudgingPhaseSchema,
  totalScore: z.number().nullable(),
});

export type SubmissionJudgingState = z.infer<typeof submissionJudgingStateSchema>;

export const submissionJudgingStateResponseSchema = submissionJudgingStateSchema.extend({
  success: z.literal(true),
});

export const submissionSummarySchema = z.object({
  id: z.number().int(),
  timestamp: z.string(),
  language: nullableText,
  comment: z.string(),
  official: z.boolean(),
  user: z
    .object({
      id: z.number().int(),
      username: z.string(),
      firstName: nullableText,
      lastName: nullableText,
    })
    .nullable(),
  contest: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  task: z.object({ id: z.number().int(), name: z.string(), title: z.string() }).nullable(),
  capabilities: z.object({
    canUpdate: z.boolean(),
    canRecompute: z.boolean(),
    canDownload: z.boolean(),
    canMoveLane: z.boolean(),
  }),
});

export type SubmissionSummary = z.infer<typeof submissionSummarySchema>;

export const submissionSummaryResponseSchema = submissionSummarySchema.extend({
  success: z.literal(true),
});

export const submissionResultRowSchema = z.object({
  datasetId: z.number().int(),
  compilationOutcome: nullableText,
  evaluationOutcome: nullableText,
  compilationTime: z.number().nullable(),
  compilationMemoryBytes: z.number().nullable(),
  score: z.number().nullable(),
  publicScore: z.number().nullable(),
  scoredAt: nullableText,
});

export const submissionResultsModelSchema = z.object({
  submissionId: z.number().int(),
  results: z.array(submissionResultRowSchema),
  files: z.array(
    z.object({
      id: z.number().int(),
      filename: z.string(),
      digest: z.string(),
    }),
  ),
});

export type SubmissionResultsModel = z.infer<typeof submissionResultsModelSchema>;

export const submissionResultsResponseSchema = submissionResultsModelSchema.extend({
  success: z.literal(true),
});

export const submissionLogsModelSchema = z.object({
  submissionId: z.number().int(),
  compilationOutcome: nullableText,
  compilationText: z.array(z.string()),
  compilationStdout: nullableText,
  compilationStderr: nullableText,
});

export type SubmissionLogsModel = z.infer<typeof submissionLogsModelSchema>;

export const submissionLogsResponseSchema = submissionLogsModelSchema.extend({
  success: z.literal(true),
});

export const submissionEvaluationRowSchema = z.object({
  id: z.number().int(),
  datasetId: z.number().int(),
  testcaseId: z.number().int(),
  testcaseName: nullableText,
  outcome: nullableText,
  text: z.array(z.string()),
  executionTime: z.number().nullable(),
  executionMemory: nullableText,
});

export const submissionEvaluationModelSchema = z.object({
  submissionId: z.number().int(),
  evaluations: z.array(submissionEvaluationRowSchema),
});

export type SubmissionEvaluationModel = z.infer<typeof submissionEvaluationModelSchema>;

export const submissionEvaluationResponseSchema = submissionEvaluationModelSchema.extend({
  success: z.literal(true),
});

const submissionSourceRefSchema = z.object({
  submissionId: z.number().int(),
  language: nullableText,
});

const submissionSourceReadableSchema = submissionSourceRefSchema.extend({
  sourceReadable: z.literal(true),
  filename: z.string(),
  digest: z.string(),
});

const submissionSourceHiddenSchema = submissionSourceRefSchema.extend({
  sourceReadable: z.literal(false),
});

export const submissionSourceModelSchema = z.union([
  submissionSourceReadableSchema,
  submissionSourceHiddenSchema,
]);

export type SubmissionSourceModel = z.infer<typeof submissionSourceModelSchema>;

export const submissionSourceResponseSchema = z.union([
  submissionSourceReadableSchema.extend({ success: z.literal(true) }),
  submissionSourceHiddenSchema.extend({ success: z.literal(true) }),
]);

export const submissionPreviousModelSchema = z.object({
  submissionId: z.number().int(),
  timestamp: z.string(),
  source: submissionSourceModelSchema.nullable(),
});

export type SubmissionPreviousModel = z.infer<typeof submissionPreviousModelSchema>;

export const submissionPreviousResponseSchema = submissionPreviousModelSchema.extend({
  success: z.literal(true),
});

const submissionTestcaseRefSchema = z.object({
  submissionId: z.number().int(),
  testcaseId: z.number().int(),
  testcaseName: nullableText,
  output: nullableText,
});

const submissionTestcaseReadableSchema = submissionTestcaseRefSchema.extend({
  testcaseReadable: z.literal(true),
  input: nullableText,
  expectedOutput: nullableText,
});

const submissionTestcaseHiddenSchema = submissionTestcaseRefSchema.extend({
  testcaseReadable: z.literal(false),
});

export const submissionTestcaseDetailSchema = z.union([
  submissionTestcaseReadableSchema,
  submissionTestcaseHiddenSchema,
]);

export type SubmissionTestcaseDetailModel = z.infer<typeof submissionTestcaseDetailSchema>;

export const submissionTestcaseDetailResponseSchema = z.union([
  submissionTestcaseReadableSchema.extend({ success: z.literal(true) }),
  submissionTestcaseHiddenSchema.extend({ success: z.literal(true) }),
]);

export const submissionListResultSchema = z.object({
  score: z.number().nullable(),
  compilation_outcome: z.string().nullable(),
  evaluation_outcome: z.string().nullable(),
});

export const submissionListRowSchema = z.object({
  id: z.number().int(),
  participation_id: z.number().int(),
  task_id: z.number().int(),
  timestamp: z.string(),
  language: nullableText,
  comment: z.string(),
  official: z.boolean(),
  tasks: z.object({
    id: z.number().int(),
    name: z.string(),
    title: z.string(),
  }),
  participations: z.object({
    users: z.object({ username: z.string() }),
    contests: z.object({ name: z.string() }),
  }),
  submission_results: z.array(submissionListResultSchema),
  files: z.array(z.object({ filename: z.string(), digest: z.string() })),
});

export type SubmissionListItem = z.infer<typeof submissionListRowSchema>;

export const submissionListResponseSchema = z.object({
  success: z.literal(true),
  submissions: z.array(submissionListRowSchema),
  totalPages: z.number().int(),
  total: z.number().int(),
});

export const recalcTypeSchema = z.enum(['score', 'evaluation', 'full']);
export type RecalcType = z.infer<typeof recalcTypeSchema>;

export const recalcOptionsSchema = z.object({
  reason: z.string(),
  datasetId: z.number().int().optional(),
});
export type RecalcOptions = z.infer<typeof recalcOptionsSchema>;

export const batchRecalcScopeSchema = z.object({
  contestId: z.number().int().optional(),
  taskId: z.number().int().optional(),
  userId: z.number().int().optional(),
});
export type BatchRecalcScope = z.infer<typeof batchRecalcScopeSchema>;

export const batchRecalcPreviewSchema = z.object({
  matched: z.number().int(),
  willProcess: z.number().int(),
  capped: z.boolean(),
  limit: z.number().int(),
});
export type BatchRecalcPreview = z.infer<typeof batchRecalcPreviewSchema>;

export const batchRecalcPreviewResponseSchema = batchRecalcPreviewSchema.extend({
  success: z.literal(true),
});

export const batchRecalcOutcomeSchema = z.object({
  submissionId: z.number().int(),
  ok: z.boolean(),
  error: z.string().optional(),
  datasetId: z.number().int().nullable().optional(),
  timedOut: z.boolean().optional(),
});

export const batchRecalcReportSchema = z.object({
  processed: z.number().int(),
  succeeded: z.number().int(),
  failed: z.number().int(),
  capped: z.boolean(),
  outcomes: z.array(batchRecalcOutcomeSchema),
  error: z.string().optional(),
});
export type BatchRecalcReport = z.infer<typeof batchRecalcReportSchema>;

export const batchRecalcReportResponseSchema = batchRecalcReportSchema.extend({
  success: z.literal(true),
});

export const batchCommentOutcomeSchema = z.object({
  submissionId: z.number().int(),
  ok: z.boolean(),
  changed: z.boolean(),
  error: z.string().optional(),
});

export const batchCommentReportSchema = z.object({
  processed: z.number().int(),
  updated: z.number().int(),
  failed: z.number().int(),
  capped: z.boolean(),
  outcomes: z.array(batchCommentOutcomeSchema),
  error: z.string().optional(),
});
export type BatchCommentReport = z.infer<typeof batchCommentReportSchema>;

export const batchCommentReportResponseSchema = batchCommentReportSchema.extend({
  success: z.literal(true),
});

export const submissionWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const submissionCommentRequestSchema = z.object({
  comment: z.string(),
});

export const submissionBatchOfficialRequestSchema = z.object({
  ids: z.array(z.number().int()),
  official: z.boolean(),
});

export const submissionBatchOfficialResponseSchema = z.object({
  success: z.literal(true),
  updated: z.number().int(),
});

export const submissionRecalcRequestSchema = z.object({
  type: recalcTypeSchema,
  options: recalcOptionsSchema,
});

export const submissionRecalcResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
  datasetId: z.number().int().nullable().optional(),
  timedOut: z.boolean().optional(),
});

export const submissionBatchTargetSchema = z.union([
  z.object({ kind: z.literal('scope'), scope: batchRecalcScopeSchema }),
  z.object({ kind: z.literal('ids'), ids: z.array(z.number().int()) }),
]);

export const submissionBatchRecalcRequestSchema = z.union([
  z.object({
    kind: z.literal('scope'),
    scope: batchRecalcScopeSchema,
    type: recalcTypeSchema,
    options: recalcOptionsSchema,
  }),
  z.object({
    kind: z.literal('ids'),
    ids: z.array(z.number().int()),
    type: recalcTypeSchema,
    options: recalcOptionsSchema,
  }),
]);

export const submissionBatchCommentRequestSchema = z.union([
  z.object({ kind: z.literal('scope'), scope: batchRecalcScopeSchema, comment: z.string() }),
  z.object({ kind: z.literal('ids'), ids: z.array(z.number().int()), comment: z.string() }),
]);
