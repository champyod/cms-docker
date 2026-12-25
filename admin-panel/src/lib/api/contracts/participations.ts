import { z } from 'zod';

export const bulkParticipationSettingsSchema = z.object({
  hidden: z.boolean().optional(),
  unrestricted: z.boolean().optional(),
  extra_time_seconds: z.number().int().optional(),
  delay_time_seconds: z.number().int().optional(),
  ip: z.string().optional(),
});

export type BulkParticipationSettings = z.infer<typeof bulkParticipationSettingsSchema>;

export const bulkParticipationSettingsRequestSchema = z.object({
  userIds: z.array(z.number().int()),
  settings: bulkParticipationSettingsSchema,
});

export const bulkParticipationSettingsResponseSchema = z.object({
  success: z.literal(true),
  updated: z.number().int().optional(),
});

export interface BulkParticipationResult {
  success: boolean;
  error?: string;
  updated?: number;
}

export const participationDetailsSchema = z.object({
  id: z.number().int(),
  contest_id: z.number().int(),
  user_id: z.number().int(),
  team_id: z.number().int().nullable(),
  hidden: z.boolean(),
  unrestricted: z.boolean(),
  delay_time_seconds: z.number().int(),
  extra_time_seconds: z.number().int(),
  starting_time: z.string(),
  ip_string: z.string(),
});

export type ParticipationDetails = z.infer<typeof participationDetailsSchema>;

export const participationDetailsResponseSchema = participationDetailsSchema.extend({
  success: z.literal(true),
});

export const participationUpdateRequestSchema = z.object({
  team_id: z.number().int().nullable().optional(),
  hidden: z.boolean().optional(),
  unrestricted: z.boolean().optional(),
  password: z.string().nullable().optional(),
  passwordKind: z.enum(['bcrypt', 'plaintext']).optional(),
  extra_time_seconds: z.number().int().optional(),
  delay_time_seconds: z.number().int().optional(),
  ip: z.string().optional(),
  starting_time: z.string().nullable().optional(),
});

export type ParticipationUpdateRequest = z.infer<typeof participationUpdateRequestSchema>;

export const participationWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const participationRevealResponseSchema = z.union([
  z.object({ success: z.literal(true), kind: z.literal('bcrypt') }),
  z.object({ success: z.literal(true), kind: z.literal('plaintext'), value: z.string() }),
]);

export const participationMessageRequestSchema = z.object({
  subject: z.string(),
  text: z.string(),
});
