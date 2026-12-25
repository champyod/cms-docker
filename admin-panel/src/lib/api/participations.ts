import {
  bulkParticipationSettingsRequestSchema,
  bulkParticipationSettingsResponseSchema,
  contestWriteResponseSchema,
  type BulkParticipationResult,
  type BulkParticipationSettings,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';

export async function setTestUser(participationId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/participations/${participationId}/test-user`, {
    method: 'POST',
    schema: contestWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function applyTeamParticipationSettings(
  contestId: number,
  userIds: readonly number[],
  settings: BulkParticipationSettings,
): Promise<BulkParticipationResult> {
  const parsed = bulkParticipationSettingsRequestSchema.safeParse({ userIds, settings });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/contests/${contestId}/participation-settings`, {
    method: 'POST',
    body: parsed.data,
    schema: bulkParticipationSettingsResponseSchema,
  });
  return outcome.ok ? { success: true, updated: outcome.value.updated } : { success: false, error: outcome.error };
}
