import { z } from 'zod';

export const rankingAccessModeSchema = z.enum(['public', 'protected']);

export const appearanceFieldsSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  organisation: z.string(),
  displayName: z.string(),
  accessMode: rankingAccessModeSchema,
  showIdColumn: z.boolean(),
  anonymous: z.boolean(),
  footerText: z.string(),
  creditsText: z.string(),
  theme: z.string(),
  scoreFormat: z.string(),
  perspectives: z.string(),
});

export type AppearanceFields = z.infer<typeof appearanceFieldsSchema>;

export const rankingAppearanceSchema = appearanceFieldsSchema.extend({
  credits: z.string(),
});

export type RankingAppearance = z.infer<typeof rankingAppearanceSchema>;

export const rankingAppearanceResponseSchema = rankingAppearanceSchema.extend({
  success: z.literal(true),
});

export const rankingAppearanceSaveResponseSchema = z.object({
  success: z.literal(true),
  appearance: rankingAppearanceSchema,
});

export const rankingCreditsSaveRequestSchema = z.object({
  credits: z.string(),
});

export const rankingCreditsSaveResponseSchema = z.object({
  success: z.literal(true),
});

export const rankingEntrySchema = z.object({
  participationId: z.number().int(),
  rank: z.number().int(),
  user: z.object({
    id: z.number().int(),
    username: z.string(),
    first_name: z.string(),
    last_name: z.string(),
  }),
  taskScores: z.record(z.string(), z.number()),
  totalScore: z.number(),
});

export type RankingEntry = z.infer<typeof rankingEntrySchema>;

export const rankingTaskColumnSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  num: z.number().int().nullable(),
  score_precision: z.number().int(),
});

export const rankingBoardSchema = z.object({
  ranking: z.array(rankingEntrySchema),
  tasks: z.array(rankingTaskColumnSchema),
});

export type RankingBoard = z.infer<typeof rankingBoardSchema>;

export const rankingBoardResponseSchema = rankingBoardSchema.extend({
  success: z.literal(true),
});

export const rankingBoardContestsResponseSchema = z.object({
  success: z.literal(true),
  contests: z.array(z.object({ id: z.number().int(), name: z.string() })),
});

export const shownContestResponseSchema = z.object({
  success: z.literal(true),
  shownContestId: z.number().int().nullable(),
});

export const rankingHideCausesSchema = z.object({
  unknownTaskHides: z.number().int(),
  withheldTaskHides: z.number().int(),
  renamedTaskHides: z.number().int(),
  unmatchedTaskHides: z.number().int(),
});

export const rankingSubchangeCausesSchema = z.object({
  hiddenTaskSubchanges: z.number().int(),
  unknownTaskSubchanges: z.number().int(),
  orphanSubchanges: z.number().int(),
});

export const rankingDiagnosticsSchema = z.union([
  z.object({
    reachable: z.literal(true),
    skippedOverrides: z.number().int(),
    skippedSubchanges: z.number().int(),
    hideCauses: rankingHideCausesSchema.nullable(),
    subchangeCauses: rankingSubchangeCausesSchema.nullable(),
  }),
  z.object({
    reachable: z.literal(false),
    reason: z.string(),
  }),
]);

export type RankingDiagnostics = z.infer<typeof rankingDiagnosticsSchema>;

export const rankingDiagnosticsResponseSchema = z.object({
  success: z.literal(true),
  diagnostics: rankingDiagnosticsSchema,
});

export const shownTargetSchema = z.object({
  id: z.string(),
  kind: z.string(),
  key: z.string(),
  reason: z.string(),
  createdBy: z.number().int().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
});

export type ShownTarget = z.infer<typeof shownTargetSchema>;

export const shownTargetsResponseSchema = z.object({
  success: z.literal(true),
  targets: z.array(shownTargetSchema),
  shownContestIds: z.array(z.number().int()),
});

export const rankingShardSchema = z.object({
  shard: z.number().int(),
  contestId: z.number().int(),
  contestName: z.string(),
});

export type RankingShard = z.infer<typeof rankingShardSchema>;

export const rankingShardsResponseSchema = z.object({
  success: z.literal(true),
  shards: z.array(rankingShardSchema),
});

export const rankingOverrideSchema = z.object({
  id: z.string(),
  contestId: z.number().int(),
  targetKind: z.string(),
  targetKey: z.string(),
  action: z.string(),
  value: z.string(),
  reason: z.string(),
  createdAt: z.string(),
  createdBy: z.number().int().nullable(),
  createdByName: z.string().nullable(),
});

export type RankingOverride = z.infer<typeof rankingOverrideSchema>;

export const rankingOverridesResponseSchema = z.object({
  success: z.literal(true),
  overrides: z.array(rankingOverrideSchema),
});

export const rankingOverrideOptionsSchema = z.object({
  contests: z.array(z.object({ id: z.number().int(), name: z.string() })),
  userKeys: z.array(z.object({ key: z.string(), label: z.string() })),
  teamKeys: z.array(z.string()),
  contestKeys: z.array(z.object({ key: z.string(), label: z.string() })),
  taskKeys: z.array(z.object({ key: z.string(), label: z.string() })),
});

export type RankingOverrideOptions = z.infer<typeof rankingOverrideOptionsSchema>;

export const rankingOverrideOptionsResponseSchema = rankingOverrideOptionsSchema.extend({
  success: z.literal(true),
});

export const rankingUserEntrySchema = z.object({
  participationId: z.number().int(),
  contestId: z.number().int(),
  userId: z.number().int(),
  username: z.string(),
  displayName: z.string(),
  teamName: z.string().nullable(),
  hidden: z.boolean(),
  taskScores: z.record(z.string(), z.number()),
  totalScore: z.number(),
  rank: z.number().int(),
});

export type RankingUserEntry = z.infer<typeof rankingUserEntrySchema>;

export const rankingTaskSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  scorePrecision: z.number().int(),
});

export type RankingTask = z.infer<typeof rankingTaskSchema>;

export const rankingUserDetailSchema = z.object({
  entry: rankingUserEntrySchema,
  tasks: z.array(rankingTaskSchema),
});

export type RankingUserDetail = z.infer<typeof rankingUserDetailSchema>;

export const rankingUserDetailResponseSchema = rankingUserDetailSchema.extend({
  success: z.literal(true),
});

export const rankingHideSourceSchema = z.union([
  z.object({
    source: z.literal('override'),
    reason: z.string().nullable(),
    createdBy: z.number().int().nullable(),
    createdByName: z.string().nullable(),
  }),
  z.object({ source: z.literal('participation') }),
]);

export type RankingHideSource = z.infer<typeof rankingHideSourceSchema>;

export const rankingHideSchema = z.object({
  id: z.string(),
  targetKind: z.string(),
  targetKey: z.string(),
  label: z.string().nullable(),
  sources: z.array(rankingHideSourceSchema),
});

export type RankingHide = z.infer<typeof rankingHideSchema>;

export const rankingHidesResponseSchema = z.object({
  success: z.literal(true),
  hides: z.array(rankingHideSchema),
});

export const rankingTargetMatchSchema = z.object({
  kind: z.string(),
  key: z.string(),
  label: z.string(),
});

export type RankingTargetMatch = z.infer<typeof rankingTargetMatchSchema>;

export const rankingTargetSearchResponseSchema = z.object({
  success: z.literal(true),
  matches: z.array(rankingTargetMatchSchema),
});

export const shownTargetCreateSchema = z.object({
  kind: z.string(),
  targetKey: z.string(),
  reason: z.string(),
});

export const shownTargetEndSchema = z.object({
  reason: z.string(),
});

export const rankingWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const rankingImpactSchema = z.object({
  columns: z.array(z.string()),
  users: z.array(z.string()),
  teams: z.array(z.string()),
  scopeMismatch: z.boolean(),
  unknownTarget: z.boolean(),
});

export type RankingImpact = z.infer<typeof rankingImpactSchema>;

export const rankingImpactResponseSchema = rankingImpactSchema.extend({
  success: z.literal(true),
});

export const rankingOverrideInputSchema = z.object({
  contestId: z.string(),
  targetKind: z.string(),
  targetKey: z.string(),
  action: z.string(),
  value: z.string(),
  reason: z.string(),
});

export type RankingOverrideInput = z.infer<typeof rankingOverrideInputSchema>;

export const rankingOverrideBatchRequestSchema = z.object({
  overrides: z.array(rankingOverrideInputSchema),
});

export const rankingOverrideBatchResponseSchema = z.object({
  success: z.literal(true),
  filed: z.number().int(),
});

export const rankingOverrideEndRequestSchema = z.object({
  ids: z.array(z.number().int()),
  reason: z.string(),
});

export const rankingOverrideEndResponseSchema = z.object({
  success: z.literal(true),
  ended: z.number().int(),
});
