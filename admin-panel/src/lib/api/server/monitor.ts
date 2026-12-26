import { monitorTargetsResponseSchema, type MonitorTarget } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadMonitorTargets(): Promise<MonitorTarget[]> {
  const body = await serverApiRequest('/api/monitor/targets', {
    schema: monitorTargetsResponseSchema,
  });
  return body.targets;
}
