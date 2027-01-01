import { dashboardActivityResponseSchema, dashboardResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadDashboard() {
  const body = await serverApiRequest('/api/stats', { schema: dashboardResponseSchema });
  const { success: _success, ...dashboard } = body;
  return dashboard;
}

export async function loadDashboardActivity() {
  const body = await serverApiRequest('/api/dashboard/activity?hours=24', {
    schema: dashboardActivityResponseSchema,
  });
  const { success: _success, ...activity } = body;
  return activity;
}
