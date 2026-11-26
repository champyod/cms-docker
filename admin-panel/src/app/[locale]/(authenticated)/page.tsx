import { getDictionary } from '@/i18n';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { prisma } from '@/lib/prisma';
import { getServiceStatus } from '@/app/actions/services';
// A server component cannot read the reviewer's zone, so it renders in the process zone.
import { formatInZone } from '@/lib/timezone';
import { DashboardPage } from '@/components/patterns/DashboardPage';
import { ServiceStateCard } from '@/components/dashboard/ServiceStateCard';
import { ActivityList } from '@/components/dashboard/ActivityList';

async function getStats() {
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
    prisma.participations.count({ where: { contests: { start: { lte: now }, stop: { gte: now } } } }),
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

async function getRecentActivity(): Promise<
  { id: number; timestamp: Date; username: string; taskName: string }[]
> {
  const submissions = await prisma.submissions.findMany({
    take: 10,
    orderBy: { timestamp: 'desc' },
    include: {
      tasks: { select: { name: true } },
      participations: { include: { users: { select: { username: true } } } },
    },
  });

  type SubmissionRow = {
    participations?: { users?: { username: string } | null } | null;
    tasks?: { name: string } | null;
  } & { id: number; timestamp: Date };

  return submissions.map(
    (s: SubmissionRow): { id: number; timestamp: Date; username: string; taskName: string } => ({
      id: s.id,
      timestamp: s.timestamp,
      username: s.participations?.users?.username ?? '',
      taskName: s.tasks?.name ?? '',
    }),
  );
}

/**
 * The dashboard: the system's state above its numbers, then the numbers, then what changed.
 *
 * The state comes first because that is the only ordering a dashboard earns: a reader who sees the
 * counts before the service state reads a number as current when the service behind it may not be.
 */
export default async function DashboardRoute({
  params: paramsPromise,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);

  const [stats, serviceStatus, recentActivity] = await Promise.all([
    getStats(),
    getServiceStatus(),
    getRecentActivity(),
  ]);

  return (
    <DashboardPage
      breadcrumbs={listBreadcrumbs(locale, 'direct', 'home', dict)}
      title={dict.dashboard.welcome}
      description={dict.dashboard.description}
      locale={locale}
      state={
        <ServiceStateCard
          status={serviceStatus.status}
          label={dict.dashboard.stats.services}
          detail={fillPlaceholders(dict.dashboard.stats.servicesRunning, {
            running: serviceStatus.running,
            total: serviceStatus.total,
          })}
        />
      }
      // Only the service card carries a status colour; a total is a fact, not a state.
      totals={[
        {
          id: 'users',
          label: dict.dashboard.stats.totalUsers,
          value: stats.usersCount,
          reference: fillPlaceholders(dict.dashboard.stats.activeContesters, {
            count: stats.activeContesters,
          }),
        },
        {
          id: 'contests',
          label: dict.dashboard.stats.totalContests,
          value: stats.contestsCount,
          reference: fillPlaceholders(dict.dashboard.stats.activeContests, {
            count: stats.activeContestsCount,
          }),
        },
        {
          id: 'submissions',
          label: dict.dashboard.stats.totalSubmissions,
          value: stats.submissionsCount,
          reference: fillPlaceholders(dict.dashboard.stats.pendingSubmissions, {
            count: stats.pendingSubmissions,
          }),
        },
      ]}
    >
      <ActivityList
        title={dict.dashboard.recentActivity}
        empty={dict.dashboard.emptyActivity}
        items={recentActivity.map((item) => ({
          id: item.id,
          sentence: fillPlaceholders(dict.dashboard.activitySubmitted, {
            user: item.username,
            task: item.taskName,
          }),
          at: item.timestamp ? formatInZone(item.timestamp.toISOString()) : '',
        }))}
      />
    </DashboardPage>
  );
}
