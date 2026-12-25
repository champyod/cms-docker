import {
  teamAddMembersRequestSchema,
  teamAddMembersResponseSchema,
  teamListResponseSchema,
  teamEditResponseSchema,
  teamWritePayloadSchema,
  teamWriteResponseSchema,
  type TeamEditData,
  type TeamSummary,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export async function getTeams(sort?: ListSortInput | null): Promise<TeamSummary[]> {
  const sortQuery = listSortQuery(sort);
  const outcome = await callApi('/api/teams', {
    schema: teamListResponseSchema,
    query: { sort: sortQuery.sort, dir: sortQuery.dir },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.teams;
}

export async function getTeamEditData(teamId: number): Promise<TeamEditData | null> {
  const outcome = await callApi(`/api/teams/${teamId}/edit`, {
    schema: teamEditResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...team } = outcome.value;
    return team;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function createTeam(payload: object): Promise<EndpointSimpleResult> {
  const parsed = teamWritePayloadSchema.safeParse(payload);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/teams', {
    method: 'POST',
    body: parsed.data,
    schema: teamWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function updateTeam(teamId: number, payload: object): Promise<EndpointSimpleResult> {
  const parsed = teamWritePayloadSchema.safeParse(payload);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/teams/${teamId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: teamWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function deleteTeam(teamId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/teams/${teamId}`, {
    method: 'DELETE',
    schema: teamWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function addUsersToTeamByUsername(
  teamId: number,
  contestId: number,
  usernames: readonly string[],
): Promise<EndpointSimpleResult & { added?: number; missing?: string[] }> {
  const parsed = teamAddMembersRequestSchema.safeParse({ contestId, usernames });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/teams/${teamId}/members`, {
    method: 'POST',
    body: parsed.data,
    schema: teamAddMembersResponseSchema,
  });
  return outcome.ok
    ? { success: true, added: outcome.value.added, missing: outcome.value.missing }
    : { success: false, error: outcome.error };
}
