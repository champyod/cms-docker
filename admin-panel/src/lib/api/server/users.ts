import type { ZodType } from 'zod';

import {
  userEditResponseSchema,
  userHistoryResponseSchema,
  userListResponseSchema,
  userProfileResponseSchema,
  userSummaryResponseSchema,
  userTeamsResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export interface UserListQuery {
  readonly page?: number;
  readonly search?: string;
  readonly perPage?: number;
  readonly sort?: ListSortInput;
}

export async function loadUsersPage(query: UserListQuery = {}) {
  const sort = listSortQuery(query.sort);
  const page = await serverApiRequest('/api/users', {
    schema: userListResponseSchema,
    query: {
      page: query.page ?? 1,
      perPage: query.perPage ?? 20,
      search: query.search ?? '',
      sort: sort.sort,
      dir: sort.dir,
    },
  });
  return {
    users: page.users,
    total: page.total,
    totalPages: page.totalPages,
    currentPage: page.currentPage,
    perPage: page.perPage,
    sort: query.sort ?? null,
  };
}

async function readUserResource<T extends { success: true }>(
  userId: number,
  resource: string,
  schema: ZodType<T>,
): Promise<Omit<T, 'success'> | null> {
  try {
    const body = await serverApiRequest(`/api/users/${userId}/${resource}`, { schema });
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadUserSummary(userId: number) {
  return readUserResource(userId, 'summary', userSummaryResponseSchema);
}

export async function loadUserProfile(userId: number) {
  return readUserResource(userId, 'profile', userProfileResponseSchema);
}

export async function loadUserTeams(userId: number) {
  const data = await readUserResource(userId, 'teams', userTeamsResponseSchema);
  return data?.memberships ?? null;
}

export async function loadUserHistory(userId: number) {
  return readUserResource(userId, 'history', userHistoryResponseSchema);
}

export async function loadUserEditData(userId: number) {
  return readUserResource(userId, 'edit', userEditResponseSchema);
}
