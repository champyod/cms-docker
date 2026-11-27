import 'server-only';

import { prisma } from '@/lib/prisma';
import {
  buildDayBuckets,
  DASHBOARD_DAY_WINDOW,
  type SubmissionBucket,
} from '@/lib/dashboard-day-window';

export type { SubmissionBucket };

export interface DashboardStats {
  readonly usersCount: number;
  readonly contestsCount: number;
  readonly activeContestsCount: number;
  readonly submissionsCount: number;
  readonly pendingSubmissions: number;
  readonly activeContesters: number;
}

export async function getStats(): Promise<DashboardStats> {
  const now = new Date();
  const [
    usersCount,
    contestsCount,
    activeContestsCount,
    submissionsCount,
    pendingSubmissions,
    activeContesters,
  ] = await Promise.all([
    prisma.users.count(),
    prisma.contests.count(),
    prisma.contests.count({ where: { AND: [{ start: { lte: now } }, { stop: { gte: now } }] } }),
    prisma.submissions.count(),
    // Pending counts submissions with any unscored result, because a reviewer works one at a time.
    prisma.submissions.count({ where: { submission_results: { some: { score: null } } } }),
    prisma.participations.count({
      where: { contests: { start: { lte: now }, stop: { gte: now } } },
    }),
  ]);

  return {
    usersCount,
    contestsCount,
    activeContestsCount,
    submissionsCount,
    pendingSubmissions,
    activeContesters,
  };
}

/**
 * Submissions per day for the trailing window, oldest first, with quiet days included.
 *
 * The window is anchored on today's midnight so the newest bar is always the current day.
 */
export async function getDailySubmissionCounts(): Promise<readonly SubmissionBucket[]> {
  const rows = await prisma.$queryRaw<{ day: Date; total: bigint }[]>`
    SELECT date_trunc('day', timestamp) AS day, count(*) AS total
    FROM submissions
    WHERE timestamp >= date_trunc('day', now()) - make_interval(days => ${DASHBOARD_DAY_WINDOW - 1})
    GROUP BY 1
  `;
  const counted = new Map<number, number>();
  for (const row of rows) counted.set(row.day.getTime(), Number(row.total));

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return buildDayBuckets(counted, today);
}

export interface RecentActivityItem {
  readonly id: number;
  readonly timestamp: Date;
  readonly username: string;
  readonly taskName: string;
}

export async function getRecentActivity(): Promise<readonly RecentActivityItem[]> {
  const submissions = await prisma.submissions.findMany({
    take: 10,
    orderBy: { timestamp: 'desc' },
    include: {
      tasks: { select: { name: true } },
      participations: { include: { users: { select: { username: true } } } },
    },
  });

  return submissions.map((submission) => ({
    id: submission.id,
    timestamp: submission.timestamp,
    username: submission.participations?.users?.username ?? '',
    taskName: submission.tasks?.name ?? '',
  }));
}
