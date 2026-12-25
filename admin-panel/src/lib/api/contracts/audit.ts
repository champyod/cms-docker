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
