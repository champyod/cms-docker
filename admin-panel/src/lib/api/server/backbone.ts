import { backboneResponseSchema, type BackboneGraph } from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { loadServiceRegistry } from './wiring';

export async function loadBackboneGraph(): Promise<BackboneGraph> {
  const body = await serverApiRequest('/api/backbone', {
    schema: backboneResponseSchema,
  });
  return body.graph;
}

/**
 * The Wiring Studio's initial graph: the unified backbone when the API serves it, otherwise the
 * registry endpoints the shell already reads, with empty lanes, until the backbone route lands.
 */
export async function loadWiringStudioGraph(): Promise<BackboneGraph> {
  try {
    return await loadBackboneGraph();
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 501)) {
      const { registry } = await loadServiceRegistry();
      return {
        services: registry.services,
        wirings: registry.wirings,
        exposures: registry.exposures,
        lanes: [],
        laneWorkers: [],
        laneRules: [],
        positions: {},
      };
    }
    throw error;
  }
}
