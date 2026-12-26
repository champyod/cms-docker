import {
  contestAvailableResponseSchema,
  contestBindingResponseSchema,
  contestCountdownResponseSchema,
  contestEditResponseSchema,
  contestParticipantAddRequestSchema,
  contestParticipantTeamRequestSchema,
  contestParticipantTeamResponseSchema,
  contestListResponseSchema,
  contestRosterResponseSchema,
  contestSettingsUpdateSchema,
  contestTaskAddRequestSchema,
  contestTasksBatchRequestSchema,
  contestTasksBatchResponseSchema,
  contestTeamRegisterableRequestSchema,
  contestTeamRosterRequestSchema,
  contestWriteResponseSchema,
  rotateContestAccountsRequestSchema,
  rotateContestAccountsResponseSchema,
  shardContestBindingsResponseSchema,
  type ContestRosterRow,
  type ContestSettingsUpdateInput,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';

const CONTESTS = '/api/contests';

function simpleResult(outcome: { readonly ok: boolean; readonly error?: string }): EndpointSimpleResult {
  return outcome.ok ? { success: true } : { success: false, error: outcome.error ?? 'The request was refused' };
}

export async function getContestCountdown(contestId: number) {
  const outcome = await callApi(`${CONTESTS}/${contestId}/countdown`, {
    schema: contestCountdownResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...data } = outcome.value;
    return data;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function getContestEditData(contestId: number) {
  const outcome = await callApi(`${CONTESTS}/${contestId}/edit`, {
    schema: contestEditResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...data } = outcome.value;
    return data;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function updateContestSettings(
  contestId: number,
  data: ContestSettingsUpdateInput,
): Promise<EndpointSimpleResult> {
  const parsed = contestSettingsUpdateSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/settings`, {
    method: 'PUT',
    body: parsed.data,
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function listContestRoster(contestId: number): Promise<readonly ContestRosterRow[]> {
  const outcome = await callApi(`${CONTESTS}/${contestId}/roster`, {
    schema: contestRosterResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.roster;
}

export async function setContestTeamRegisterable(
  contestId: number,
  teamId: number,
  registerable: boolean,
): Promise<EndpointSimpleResult> {
  const parsed = contestTeamRegisterableRequestSchema.safeParse({ registerable });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/teams/${teamId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function addTeamToRoster(contestId: number, teamId: number): Promise<EndpointSimpleResult> {
  const parsed = contestTeamRosterRequestSchema.safeParse({ teamId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/teams`, {
    method: 'POST',
    body: parsed.data,
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function removeTeamFromRoster(contestId: number, teamId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`${CONTESTS}/${contestId}/teams/${teamId}`, {
    method: 'DELETE',
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function addParticipant(contestId: number, userId: number): Promise<EndpointSimpleResult> {
  const parsed = contestParticipantAddRequestSchema.safeParse({ userId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/participants`, {
    method: 'POST',
    body: parsed.data,
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function removeParticipant(participationId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/participations/${participationId}`, {
    method: 'DELETE',
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function addTaskToContest(contestId: number, taskId: number): Promise<EndpointSimpleResult> {
  const parsed = contestTaskAddRequestSchema.safeParse({ taskId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/tasks`, {
    method: 'POST',
    body: parsed.data,
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

export async function removeTaskFromContest(contestId: number, taskId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`${CONTESTS}/${contestId}/tasks/${taskId}`, {
    method: 'DELETE',
    schema: contestWriteResponseSchema,
  });
  return simpleResult(outcome);
}

async function writeTaskBatch(
  contestId: number,
  action: 'attach' | 'detach',
  taskIds: readonly number[],
): Promise<EndpointSimpleResult & { changed?: number }> {
  const parsed = contestTasksBatchRequestSchema.safeParse({ action, taskIds });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/tasks/batch`, {
    method: 'POST',
    body: parsed.data,
    schema: contestTasksBatchResponseSchema,
  });
  return outcome.ok ? { success: true, changed: outcome.value.changed } : { success: false, error: outcome.error };
}

export async function attachContestTasks(contestId: number, taskIds: readonly number[]) {
  return writeTaskBatch(contestId, 'attach', taskIds);
}

export async function detachContestTasks(contestId: number, taskIds: readonly number[]) {
  return writeTaskBatch(contestId, 'detach', taskIds);
}

export async function addTeamToContest(
  contestId: number,
  teamId: number,
  options: { hidden?: boolean; unrestricted?: boolean } = {},
): Promise<EndpointSimpleResult & { added?: number }> {
  const parsed = contestParticipantTeamRequestSchema.safeParse({ teamId, ...options });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${CONTESTS}/${contestId}/participants/teams`, {
    method: 'POST',
    body: parsed.data,
    schema: contestParticipantTeamResponseSchema,
  });
  return outcome.ok ? { success: true, added: outcome.value.added } : { success: false, error: outcome.error };
}

export async function getAvailableContests(): Promise<
  | { success: true; contests: Array<{ id: number; name: string; is_active: boolean }> }
  | { success: false; error: string }
> {
  const outcome = await callApi('/api/contests/available', {
    schema: contestAvailableResponseSchema,
  });
  return outcome.ok
    ? { success: true, contests: outcome.value.contests }
    : { success: false, error: outcome.error };
}

export async function getContests(params: { page?: number; search?: string } = {}) {
  const outcome = await callApi('/api/contests', {
    schema: contestListResponseSchema,
    query: { page: params.page ?? 1, search: params.search ?? '' },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...page } = outcome.value;
  return page;
}

export async function getBoundContestId(): Promise<
  | {
      success: true;
      binding: {
        source: 'registry' | 'deployment';
        contestId: number | null;
        matchedBy: 'declared-shard' | 'consensus' | null;
      };
    }
  | { success: false; error?: string }
> {
  const outcome = await callApi('/api/contests/bound', { schema: contestBindingResponseSchema });
  return outcome.ok
    ? { success: true, binding: outcome.value.binding }
    : { success: false, error: outcome.error };
}

export async function getShardContestBindings(): Promise<
  | {
      success: true;
      bindings: Array<{ id: number; name: string; role: string; shard: number; contestId: number }>;
    }
  | { success: false; bindings: []; error: string }
> {
  const outcome = await callApi('/api/contests/shard-bindings', {
    schema: shardContestBindingsResponseSchema,
  });
  return outcome.ok
    ? { success: true, bindings: outcome.value.bindings }
    : { success: false, bindings: [], error: outcome.error };
}

export async function activateContest(contestId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/contests/${contestId}/activate`, {
    method: 'POST',
    schema: contestWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function rotateContestAccounts(
  contestId: number,
  userIds: readonly number[],
  teamId: number | null,
  reason: string,
): Promise<{ success: boolean; error?: string; rotated?: number; assigned?: number }> {
  const parsed = rotateContestAccountsRequestSchema.safeParse({ userIds, teamId, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/contests/${contestId}/accounts/rotate`, {
    method: 'POST',
    body: parsed.data,
    schema: rotateContestAccountsResponseSchema,
  });
  return outcome.ok
    ? { success: true, rotated: outcome.value.rotated, assigned: outcome.value.assigned }
    : { success: false, error: outcome.error };
}
