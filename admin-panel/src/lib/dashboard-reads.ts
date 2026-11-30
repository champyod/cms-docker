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
  /** Submissions the evaluation service has not picked up yet: no result row exists at all. */
  readonly queuedSubmissions: number;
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
    queuedSubmissions,
    activeContesters,
  ] = await Promise.all([
    prisma.users.count(),
    prisma.contests.count(),
    prisma.contests.count({ where: { AND: [{ start: { lte: now } }, { stop: { gte: now } }] } }),
    prisma.submissions.count(),
    // Pending counts submissions with any unscored result, because a reviewer works one at a time.
    prisma.submissions.count({ where: { submission_results: { some: { score: null } } } }),
    // The queue is the other half of that fact: a submission with no result row at all has not been
    // picked up by the evaluation service yet, so it is waiting to be judged, not waiting to be read.
    prisma.submissions.count({ where: { submission_results: { none: {} } } }),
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
    queuedSubmissions,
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
  return bucketRows(rows);
}

/**
 * Scored answers per day, same window and same bucketing as incoming answers.
 *
 * Why scored_at and not the submission timestamp: the pair is read side by side to show whether
 * scoring keeps up with arrivals, so the second series must be dated by the work, not the arrival.
 */
export async function getDailyScoredCounts(): Promise<readonly SubmissionBucket[]> {
  const rows = await prisma.$queryRaw<{ day: Date; total: bigint }[]>`
    SELECT date_trunc('day', scored_at) AS day, count(*) AS total
    FROM submission_results
    WHERE scored_at IS NOT NULL
      AND scored_at >= date_trunc('day', now()) - make_interval(days => ${DASHBOARD_DAY_WINDOW - 1})
    GROUP BY 1
  `;
  return bucketRows(rows);
}

/** One bucketing rule for every daily series, so two series cannot disagree about the window. */
function bucketRows(rows: readonly { day: Date; total: bigint }[]): readonly SubmissionBucket[] {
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
