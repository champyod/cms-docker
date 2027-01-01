import { getDictionary } from '@/i18n';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { Card } from '@/components/core/Card';
import {
  Users,
  Trophy,
  FileCode,
  Activity,
  Clock,
} from 'lucide-react';
import { loadDashboard } from '@/lib/api/server/dashboard';
import { loadServiceStatus } from '@/lib/api/server/services';
import { PageSurface } from '@/components/core/PageSurface';
import { ServiceStatusTable } from '@/components/resources/ServiceStatusTable';
import { Grid, Stack } from '@/components/core/Layout';
import { Text } from '@/components/core/Typography';
import { EmptyState } from '@/components/core/EmptyState';
// Why the bare form: this page is a server component, so the activity row cannot read the
// reviewer's own zone from a client context; the zone of record is the one this process renders in.
import { formatInZone } from '@/lib/timezone';
import { TrendChart } from '@/components/core/charts/TrendChart';
import { loadDashboardActivity } from '@/lib/api/server/dashboard';

export default async function DashboardPage({
  params: paramsPromise,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);
  // No guard: the registry declares this route open to every signed-in admin.

  const [dashboard, serviceStatus, activity] = await Promise.all([loadDashboard(), loadServiceStatus(), loadDashboardActivity()]);
  const { stats, recentActivity } = dashboard;

  return (
    <PageSurface
      breadcrumbs={listBreadcrumbs(locale, 'workbench', 'home', dict)}
      title={dict.dashboard.welcome}
      description={dict.dashboard.description}
    >
      <Grid cols={4}>
        <Card className="p-6 flex flex-col gap-4 relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Users className="w-24 h-24" />
          </div>
          <Stack direction="row" justify="between" align="start" className="z-10" gap={0}>
            <Stack gap={2}>
              <Text variant="small" color="text-muted-foreground">{dict.dashboard.stats.totalUsers}</Text>
              <Text variant="h1">{stats.usersCount}</Text>
            </Stack>
            <div className="p-2 bg-primary/10 rounded-lg text-primary">
              <Users className="w-5 h-5" />
            </div>
          </Stack>
          <Stack direction="row" align="center" gap={2} className="z-10">
            <Text variant="small" color="text-muted-foreground">
              {stats.activeContesters} enrolled in running contests
            </Text>
          </Stack>
        </Card>

        <Card className="p-6 flex flex-col gap-4 relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Trophy className="w-24 h-24" />
          </div>
          <Stack direction="row" justify="between" align="start" className="z-10" gap={0}>
            <Stack gap={2}>
              <Text variant="small" color="text-muted-foreground">{dict.dashboard.stats.totalContests}</Text>
              <Text variant="h1">{stats.contestsCount}</Text>
            </Stack>
            <div className="p-2 bg-warning/10 rounded-lg text-warning">
              <Trophy className="w-5 h-5" />
            </div>
          </Stack>
          <Stack direction="row" align="center" gap={2} className="z-10 text-warning">
            <Activity className="w-4 h-4" />
            <Text variant="small" color="text-warning">{stats.activeContestsCount} Active Now</Text>
          </Stack>
        </Card>

        <Card className="p-6 flex flex-col gap-4 relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <FileCode className="w-24 h-24" />
          </div>
          <Stack direction="row" justify="between" align="start" className="z-10" gap={0}>
            <Stack gap={2}>
              <Text variant="small" color="text-muted-foreground">{dict.dashboard.stats.totalSubmissions}</Text>
              <Text variant="h1">{stats.submissionsCount}</Text>
            </Stack>
            <div className="p-2 bg-info/10 rounded-lg text-info">
              <FileCode className="w-5 h-5" />
            </div>
          </Stack>
          <Stack direction="row" align="center" gap={2} className="z-10 text-muted-foreground">
            <Clock className="w-4 h-4" />
            <Text variant="small" color="text-muted-foreground">{stats.pendingSubmissions} Pending</Text>
          </Stack>
        </Card>

      </Grid>

      <ServiceStatusTable data={serviceStatus} copy={dict.dashboard.serviceStatus} />

      <Card className="p-4">
        <h2 className="text-base font-semibold">{dict.dashboard.activity.title}</h2>
        <TrendChart
          label={dict.dashboard.activity.label}
          points={activity.samples.map((sample) => sample.submissions)}
          formatValue={(value) => `${value} ${dict.dashboard.activity.unit}`}
        />
      </Card>

      <Stack gap={4}>
        <Text variant="h2">Recent Activity</Text>
        <Card className="p-6 overflow-hidden">
          {recentActivity.length > 0 ? (
            <Stack gap={3}>
              {recentActivity.map((item) => (
                <Stack key={item.id} direction="row" align="center" gap={4} className="p-3 rounded-lg bg-muted/50 border border-border">
                  <div className="p-2 bg-info/10 rounded-lg text-info">
                    <FileCode className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <Text variant="small">
                      <span className="font-medium text-primary">{item.username}</span>
                      {' submitted to '}
                      <span className="font-medium text-warning">{item.taskName}</span>
                    </Text>
                  </div>
                  <Text variant="muted" className="whitespace-nowrap">
                    {item.timestamp ? formatInZone(item.timestamp) : ''}
                  </Text>
                </Stack>
              ))}
            </Stack>
          ) : (
            <EmptyState icon={FileCode} title="No recent activity to display" />
          )}
        </Card>
      </Stack>
    </PageSurface>
  );
}
