import {
  bulkParticipationSettingsRequestSchema,
  bulkParticipationSettingsResponseSchema,
  contestWriteResponseSchema,
  participationDetailsResponseSchema,
  participationMessageRequestSchema,
  participationRevealResponseSchema,
  participationUpdateRequestSchema,
  participationWriteResponseSchema,
  type BulkParticipationResult,
  type BulkParticipationSettings,
  type ParticipationDetails,
  type ParticipationUpdateRequest,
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

export async function getParticipationDetails(
  participationId: number,
): Promise<ParticipationDetails | null> {
  const outcome = await callApi(`/api/participations/${participationId}/details`, {
    schema: participationDetailsResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...details } = outcome.value;
    return details;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function updateParticipation(
  participationId: number,
  data: ParticipationUpdateRequest,
): Promise<EndpointSimpleResult> {
  const parsed = participationUpdateRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/participations/${participationId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: participationWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function revealParticipationPassword(
  participationId: number,
): Promise<
  | { success: true; kind: 'bcrypt' }
  | { success: true; kind: 'plaintext'; value: string }
  | { success: false; error: string }
> {
  const outcome = await callApi(`/api/participations/${participationId}/password-reveal`, {
    method: 'POST',
    schema: participationRevealResponseSchema,
  });
  return outcome.ok ? outcome.value : { success: false, error: outcome.error };
}

export async function sendMessage(
  participationId: number,
  data: { subject: string; text: string },
): Promise<EndpointSimpleResult> {
  const parsed = participationMessageRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/participations/${participationId}/messages`, {
    method: 'POST',
    body: parsed.data,
    schema: participationWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}
