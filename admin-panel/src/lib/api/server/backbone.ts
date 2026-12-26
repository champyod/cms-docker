import { backboneResponseSchema, type BackboneGraph } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadBackboneGraph(): Promise<BackboneGraph> {
  const body = await serverApiRequest('/api/backbone', {
    schema: backboneResponseSchema,
  });
  return body.graph;
}
