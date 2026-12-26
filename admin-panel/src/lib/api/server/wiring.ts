import { registryResponseSchema } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadServiceRegistry() {
  const body = await serverApiRequest('/api/services/wiring', {
    schema: registryResponseSchema,
  });
  return { registry: body.registry, frontVhosts: body.frontVhosts };
}
