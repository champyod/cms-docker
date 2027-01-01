import { z } from 'zod';

export const dashboardStatsSchema = z.object({
  usersCount: z.number().int(),
  contestsCount: z.number().int(),
  activeContestsCount: z.number().int(),
  submissionsCount: z.number().int(),
  pendingSubmissions: z.number().int(),
  activeContesters: z.number().int(),
});

export type DashboardStats = z.infer<typeof dashboardStatsSchema>;

export const dashboardActivityRowSchema = z.object({
  id: z.number().int(),
  timestamp: z.string(),
  username: z.string(),
  taskName: z.string(),
});

export type DashboardActivityRow = z.infer<typeof dashboardActivityRowSchema>;

export const dashboardResponseSchema = z.object({
  success: z.literal(true),
  stats: dashboardStatsSchema,
  recentActivity: z.array(dashboardActivityRowSchema),
});

export const dashboardActivitySampleSchema = z.object({
  bucketStart: z.string(),
  activeContests: z.number().int(),
  submissions: z.number().int(),
});

export const dashboardActivityResponseSchema = z.object({
  success: z.literal(true),
  samples: z.array(dashboardActivitySampleSchema),
});
