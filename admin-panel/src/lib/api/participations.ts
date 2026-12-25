import { contestWriteResponseSchema } from '@/lib/api/contracts';
import { callApi, type EndpointSimpleResult } from '@/lib/api/endpoint';

export async function setTestUser(participationId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/participations/${participationId}/test-user`, {
    method: 'POST',
    schema: contestWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}
