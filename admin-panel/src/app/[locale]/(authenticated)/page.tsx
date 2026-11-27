import { getDictionary } from '@/i18n';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { getDailySubmissionCounts, getRecentActivity, getStats } from '@/lib/dashboard-reads';
import { getServiceStatus } from '@/app/actions/services';
// A server component cannot read the reviewer's zone, so it renders in the process zone.
import { formatInZone } from '@/lib/timezone';
import { DashboardPage } from '@/components/patterns/DashboardPage';
import { ServiceStateCard } from '@/components/dashboard/ServiceStateCard';
import { DailyActivityChart } from '@/components/dashboard/DailyActivityChart';
import { ActivityList } from '@/components/dashboard/ActivityList';

export default async function DashboardRoute({
  params: paramsPromise,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);
  // Why the registry read: it declares the route's permission in one place and returns the caller's
  // effective set, so every layer below is pruned by the answer the shell navigates by.
  const permissions = await authorizeRoutePage('home');

  const [stats, dailyCounts, recentActivity] = await Promise.all([
    getStats(),
    getDailySubmissionCounts(),
    getRecentActivity(),
  ]);
  // Why both: the action refuses a caller without either verb, and a reviewer who may not see
  // service state should read a dashboard without it, not a page that fails to render.
  const serviceStatus =
    permissions.has('service:read') && permissions.has('service:list')
      ? await getServiceStatus()
      : null;

  const axis: [string, string, string] = [
    dailyCounts[0]?.label ?? '',
    dailyCounts[Math.floor(dailyCounts.length / 2)]?.label ?? '',
    dailyCounts.at(-1)?.label ?? '',
  ];

  return (
    <DashboardPage
      breadcrumbs={listBreadcrumbs(locale, 'direct', 'home', dict)}
      title={dict.dashboard.welcome}
      description={dict.dashboard.description}
      locale={locale}
      state={
        serviceStatus && (
          <ServiceStateCard
            status={serviceStatus.status}
            label={dict.dashboard.stats.services}
            detail={fillPlaceholders(dict.dashboard.stats.servicesRunning, {
              running: serviceStatus.running,
              total: serviceStatus.total,
            })}
          />
        )
      }
      chart={
        <DailyActivityChart
          title={dict.dashboard.submissionsPerDay}
          points={[...dailyCounts]}
          todayLabel={dict.dashboard.today}
          formatMean={(mean) =>
            fillPlaceholders(dict.dashboard.dayMean, { count: Math.round(mean) })
          }
          axis={axis}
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
