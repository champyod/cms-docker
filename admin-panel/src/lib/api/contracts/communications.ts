import { z } from 'zod';

const nullableText = z.string().nullable();

export const announcementRowSchema = z.object({
  id: z.number().int(),
  subject: z.string(),
  text: z.string(),
  timestamp: z.string(),
  admins: z.object({ username: z.string() }).nullable().optional(),
});

export type AnnouncementRow = z.infer<typeof announcementRowSchema>;

export const announcementsResponseSchema = z.object({
  success: z.literal(true),
  announcements: z.array(announcementRowSchema),
});

export const announcementCreateRequestSchema = z.object({
  contestId: z.number().int(),
  subject: z.string(),
  text: z.string(),
});

export const announcementWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const questionResolutionKindSchema = z.enum(['clarification_needed', 'settled_by_statement']);

export type QuestionResolutionKind = z.infer<typeof questionResolutionKindSchema>;

export const questionRowSchema = z.object({
  id: z.number().int(),
  subject: z.string(),
  text: z.string(),
  ignored: z.boolean(),
  reply_timestamp: nullableText,
  reply_subject: nullableText,
  reply_text: nullableText,
  resolution_kind: questionResolutionKindSchema.nullable().optional(),
  question_timestamp: z.string(),
  participations: z
    .object({ users: z.object({ username: z.string() }) })
    .nullable()
    .optional(),
});

export type QuestionRow = z.infer<typeof questionRowSchema>;

export const questionsResponseSchema = z.object({
  success: z.literal(true),
  questions: z.array(questionRowSchema),
});

export const questionReplyRequestSchema = z.object({
  reply_subject: z.string(),
  reply_text: z.string(),
  resolution_kind: questionResolutionKindSchema.optional(),
});

export const questionWriteResponseSchema = z.object({
  success: z.literal(true),
});
