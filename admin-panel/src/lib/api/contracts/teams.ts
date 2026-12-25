import { z } from 'zod';

const nullableText = z.string().nullable();
const nullableInt = z.number().int().nullable();

export const teamLeaderSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});

export const teamSummarySchema = z.object({
  id: z.number().int(),
  code: nullableText,
  name: nullableText,
  organization: nullableText,
  leaderId: nullableInt,
  registerable: z.boolean().nullable(),
  leader: teamLeaderSchema.nullable(),
  participationCount: z.number().int(),
});

export type TeamSummary = z.infer<typeof teamSummarySchema>;

export const teamListResponseSchema = z.object({
  success: z.literal(true),
  teams: z.array(teamSummarySchema),
});

export const teamSummaryResponseSchema = teamSummarySchema.extend({
  success: z.literal(true),
});

export const teamEditDataSchema = z.object({
  id: z.number().int(),
  code: nullableText,
  name: nullableText,
  registerable: z.boolean().nullable(),
});

export type TeamEditData = z.infer<typeof teamEditDataSchema>;

export const teamEditResponseSchema = teamEditDataSchema.extend({
  success: z.literal(true),
});

export const teamMemberSchema = z.object({
  userId: nullableInt,
  username: nullableText,
  firstName: nullableText,
  lastName: nullableText,
  contests: z.array(
    z.object({
      id: nullableInt,
      name: nullableText,
    }),
  ),
});

export type TeamMember = z.infer<typeof teamMemberSchema>;

export const teamMembersResponseSchema = z.object({
  success: z.literal(true),
  members: z.array(teamMemberSchema),
});

export const teamContestSchema = z.object({
  id: nullableInt,
  name: nullableText,
  description: nullableText,
  start: nullableText,
  stop: nullableText,
});

export type TeamContest = z.infer<typeof teamContestSchema>;

export const teamContestsResponseSchema = z.object({
  success: z.literal(true),
  contests: z.array(teamContestSchema),
});

export const teamWritePayloadSchema = z.object({
  code: z.string().optional(),
  name: z.string().optional(),
  registerable: z.boolean().optional(),
});

export const teamWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const teamAddMembersRequestSchema = z.object({
  contestId: z.number().int(),
  usernames: z.array(z.string()),
});

export const teamAddMembersResponseSchema = z.object({
  success: z.literal(true),
  added: z.number().int().optional(),
  missing: z.array(z.string()).optional(),
});
