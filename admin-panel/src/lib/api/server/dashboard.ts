import { dashboardResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadDashboard() {
  const body = await serverApiRequest('/api/stats', { schema: dashboardResponseSchema });
  const { success: _success, ...dashboard } = body;
  return dashboard;
}
