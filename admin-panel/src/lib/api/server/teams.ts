import type { ZodType } from 'zod';

import {
  teamContestsResponseSchema,
  teamEditResponseSchema,
  teamListResponseSchema,
  teamMembersResponseSchema,
  teamSummaryResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export async function loadTeams(sort?: ListSortInput | null) {
  const sortQuery = listSortQuery(sort);
  const body = await serverApiRequest('/api/teams', {
    schema: teamListResponseSchema,
    query: { sort: sortQuery.sort, dir: sortQuery.dir },
  });
  return body.teams;
}

async function readTeamResource<T extends { success: true }>(
  teamId: number,
  resource: string,
  schema: ZodType<T>,
): Promise<Omit<T, 'success'> | null> {
  try {
    const body = await serverApiRequest(`/api/teams/${teamId}/${resource}`, { schema });
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadTeamSummary(teamId: number) {
  return readTeamResource(teamId, 'summary', teamSummaryResponseSchema);
}

export async function loadTeamEditData(teamId: number) {
  return readTeamResource(teamId, 'edit', teamEditResponseSchema);
}

export async function loadTeamMembers(teamId: number) {
  const data = await readTeamResource(teamId, 'members', teamMembersResponseSchema);
  return data?.members ?? null;
}

export async function loadTeamContests(teamId: number) {
  const data = await readTeamResource(teamId, 'contests', teamContestsResponseSchema);
  return data?.contests ?? null;
}
