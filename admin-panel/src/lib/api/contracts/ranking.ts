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
