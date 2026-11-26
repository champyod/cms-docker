import { getDictionary } from '@/i18n';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { prisma } from '@/lib/prisma';
import { getServiceStatus } from '@/app/actions/services';
// Why the bare form: this page is a server component, so the activity row cannot read the
// reviewer's own zone from a client context; the zone of record is the one this process renders in.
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
    // A submission is pending while any of its results has no score; the count is of submissions,
    // not of results, because a reviewer works one submission at a time.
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
          running={serviceStatus.running}
          total={serviceStatus.total}
          label={dict.dashboard.stats.services}
          detail={dict.dashboard.stats.servicesRunning
            .replace('{running}', String(serviceStatus.running))
            .replace('{total}', String(serviceStatus.total))}
        />
      }
      // The three totals are facts, so they stay neutral; the only state on the page is the
      // service card above them, which keeps colour meaning one thing.
      totals={[
        {
          label: dict.dashboard.stats.totalUsers,
          value: stats.usersCount,
          reference: dict.dashboard.stats.activeContesters.replace(
            '{count}',
            String(stats.activeContesters),
          ),
        },
        {
          label: dict.dashboard.stats.totalContests,
          value: stats.contestsCount,
          reference: dict.dashboard.stats.activeContests.replace(
            '{count}',
            String(stats.activeContestsCount),
          ),
        },
        {
          label: dict.dashboard.stats.totalSubmissions,
          value: stats.submissionsCount,
          reference: dict.dashboard.stats.pendingSubmissions.replace(
            '{count}',
            String(stats.pendingSubmissions),
          ),
        },
      ]}
    >
      <ActivityList
        title={dict.dashboard.recentActivity}
        empty={dict.dashboard.emptyActivity}
        items={recentActivity.map((item) => ({
          id: item.id,
          sentence: dict.dashboard.activitySubmitted
            .replace('{user}', item.username)
            .replace('{task}', item.taskName),
          at: item.timestamp ? formatInZone(item.timestamp.toISOString()) : '',
        }))}
      />
    </DashboardPage>
  );
}
