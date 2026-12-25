import { groupWriteRequestSchema, groupWriteResponseSchema } from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointResult } from '@/lib/api/endpoint';

const GROUP_BASE = '/api/groups';

export async function createGroup(
  name: string,
  description: string,
  permissionKeys: string[],
  reason: string,
): Promise<EndpointResult<{ id: number }>> {
  const parsed = groupWriteRequestSchema.safeParse({ name, description, permissionKeys, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(GROUP_BASE, {
    method: 'POST',
    body: parsed.data,
    schema: groupWriteResponseSchema,
  });
  return outcome.ok ? { success: true, data: { id: outcome.value.id } } : { success: false, error: outcome.error };
}

export async function updateGroup(
  id: number,
  name: string,
  description: string,
  permissionKeys: string[],
  reason: string,
): Promise<EndpointResult<{ id: number }>> {
  const parsed = groupWriteRequestSchema.safeParse({ name, description, permissionKeys, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${GROUP_BASE}/${id}`, {
    method: 'PUT',
    body: parsed.data,
    schema: groupWriteResponseSchema,
  });
  return outcome.ok ? { success: true, data: { id: outcome.value.id } } : { success: false, error: outcome.error };
}

export async function deleteGroup(id: number, reason: string): Promise<EndpointResult<{ id: number }>> {
  const outcome = await callApi(`${GROUP_BASE}/${id}`, {
    method: 'DELETE',
    query: { reason },
    schema: groupWriteResponseSchema,
  });
  return outcome.ok ? { success: true, data: { id: outcome.value.id } } : { success: false, error: outcome.error };
}
