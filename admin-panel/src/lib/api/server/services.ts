import { serviceStatusResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadServiceStatus() {
  const body = await serverApiRequest('/api/services/status', {
    schema: serviceStatusResponseSchema,
  });
  const { success: _success, ...status } = body;
  return status;
}
