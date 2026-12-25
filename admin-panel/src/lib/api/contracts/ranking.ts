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
