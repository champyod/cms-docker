import { z } from 'zod';

const nullableText = z.string().nullable();
const nullableInt = z.number().int().nullable();

export const userListRowSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  email: nullableText,
  timezone: nullableText,
  preferred_languages: z.array(z.string()),
  status: nullableText,
  organization: nullableText,
  country: nullableText,
  _count: z.object({ participations: z.number().int() }),
  participations: z.array(
    z.object({
      teams: z.object({ code: z.string(), name: z.string() }).nullable(),
    }),
  ),
});

export type UsersPageRow = z.infer<typeof userListRowSchema>;

export const userListResponseSchema = z.object({
  success: z.literal(true),
  users: z.array(userListRowSchema),
  total: z.number().int(),
  totalPages: z.number().int(),
  currentPage: z.number().int(),
  perPage: z.number().int(),
  search: z.string().optional(),
  sort: z
    .object({ key: z.string(), direction: z.enum(['asc', 'desc']) })
    .nullable()
    .optional(),
});

export const userSummarySchema = z.object({
  id: z.number().int(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  status: nullableText,
  organization: nullableText,
  country: nullableText,
  participationCount: z.number().int(),
  teamCodes: z.array(z.string()),
});

export type UserSummary = z.infer<typeof userSummarySchema>;

export const userSummaryResponseSchema = userSummarySchema.extend({ success: z.literal(true) });

export const userProfileSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: nullableText,
  timezone: nullableText,
  preferredLanguages: z.array(z.string()),
  status: nullableText,
  organization: nullableText,
  country: nullableText,
});

export type UserProfile = z.infer<typeof userProfileSchema>;

export const userProfileResponseSchema = userProfileSchema.extend({ success: z.literal(true) });

export const userTeamMembershipSchema = z.object({
  id: z.number().int(),
  contestId: nullableInt,
  contestName: nullableText,
  teamId: nullableInt,
  teamCode: nullableText,
  teamName: nullableText,
});

export type UserTeamMembership = z.infer<typeof userTeamMembershipSchema>;

export const userTeamsResponseSchema = z.object({
  success: z.literal(true),
  memberships: z.array(userTeamMembershipSchema),
});

export const userHistoryParticipationSchema = z.object({
  id: z.number().int(),
  contestId: nullableInt,
  contestName: nullableText,
  contestStart: nullableText,
  contestStop: nullableText,
  teamId: nullableInt,
  teamCode: nullableText,
  startingTime: nullableText,
  delayTimeSeconds: nullableInt,
  extraTimeSeconds: nullableInt,
});

export const userHistorySubmissionSchema = z.object({
  id: z.number().int(),
  contestId: nullableInt,
  contestName: nullableText,
  taskId: nullableInt,
  taskName: nullableText,
  timestamp: z.string(),
  language: nullableText,
  official: z.boolean().nullable(),
  score: z.number().nullable(),
});

export const userHistorySchema = z.object({
  accountAccess: z.object({ lastLoginAt: nullableText }),
  participations: z.array(userHistoryParticipationSchema),
  contests: z.array(
    z.object({
      id: nullableInt,
      name: nullableText,
      start: nullableText,
      stop: nullableText,
      timezone: nullableText,
    }),
  ),
  teams: z.array(
    z.object({
      id: nullableInt,
      code: nullableText,
      name: nullableText,
    }),
  ),
  submissions: z.array(userHistorySubmissionSchema),
  recentContestActivity: z.array(userHistorySubmissionSchema),
});

export type UserHistory = z.infer<typeof userHistorySchema>;

export const userHistoryResponseSchema = userHistorySchema.extend({ success: z.literal(true) });

export const safeUserSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  email: nullableText,
  timezone: nullableText,
  preferred_languages: z.array(z.string()),
});

export type SafeUser = z.infer<typeof safeUserSchema>;

export const userEditResponseSchema = safeUserSchema.extend({ success: z.literal(true) });

export const userIdsResponseSchema = z.object({
  success: z.literal(true),
  ids: z.array(z.number().int()),
});

export const userRevealResponseSchema = z.union([
  z.object({ success: z.literal(true), kind: z.literal('bcrypt') }),
  z.object({ success: z.literal(true), kind: z.literal('plaintext'), value: z.string() }),
]);

export const userWritePayloadSchema = z.object({
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  email: z.string().optional(),
  password: z.string().optional(),
  timezone: z.string().optional(),
  preferred_languages: z.array(z.string()).optional(),
  contestId: z.union([z.number().int(), z.string()]).optional(),
  teamCode: z.string().optional(),
  passwordKind: z.enum(['bcrypt', 'plaintext']).optional(),
});

export type UserWritePayload = z.infer<typeof userWritePayloadSchema>;

export const userWriteResponseSchema = z.object({
  success: z.literal(true),
  user: safeUserSchema,
});

export const userDeleteResponseSchema = z.object({
  success: z.literal(true),
});

export const userBatchFailureSchema = z.object({
  id: z.number().int().optional(),
  reason: z.string(),
});

export type UserBatchFailure = z.infer<typeof userBatchFailureSchema>;

export const userBatchResponseSchema = z.object({
  success: z.literal(true),
  error: z.string().optional(),
  addedCount: z.number().int().optional(),
  removedCount: z.number().int().optional(),
  updatedCount: z.number().int().optional(),
  count: z.number().int().optional(),
  downloadUrl: z.string().optional(),
  failed: z.array(userBatchFailureSchema).optional(),
  note: z.string().optional(),
  teamId: z.number().int().optional(),
  teamCode: z.string().optional(),
});

export interface UserBatchResult {
  success: boolean;
  error?: string;
  addedCount?: number;
  removedCount?: number;
  updatedCount?: number;
  count?: number;
  downloadUrl?: string;
  failed?: UserBatchFailure[];
  note?: string;
  teamId?: number;
  teamCode?: string;
}

export const userBulkRowRequestSchema = z.object({
  rowIndex: z.number().int(),
  first_name: z.string(),
  last_name: z.string(),
  username: z.string(),
  password: z.string().optional(),
  email: z.string().optional(),
  timezone: z.string().optional(),
  team: z.string().optional(),
});

export const userBulkRequestSchema = z.object({
  rows: z.array(userBulkRowRequestSchema),
  usernameTemplate: z.string().optional(),
  passwordTemplate: z.string().optional(),
  usernameConfig: z.unknown().optional(),
  passwordConfig: z.unknown().optional(),
  contestId: z.union([z.number().int(), z.string()]).optional(),
  ip: z.string().optional(),
  passwordKind: z.enum(['bcrypt', 'plaintext']).optional(),
});

export const userBulkResponseSchema = z.object({
  success: z.literal(true),
  error: z.string().optional(),
  createdCount: z.number().int().optional(),
  failedCount: z.number().int().optional(),
  downloadUrl: z.string().optional(),
  count: z.number().int().optional(),
  note: z.string().optional(),
  failed: z
    .array(z.object({ rowIndex: z.number().int(), reason: z.string() }))
    .optional(),
});

export interface UserBulkResult {
  success: boolean;
  error?: string;
  createdCount?: number;
  failedCount?: number;
  downloadUrl?: string;
  count?: number;
  note?: string;
  failed?: Array<{ rowIndex: number; reason: string }>;
}
