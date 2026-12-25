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
