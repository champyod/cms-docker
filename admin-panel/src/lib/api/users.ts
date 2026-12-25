import {
  userEditResponseSchema,
  userIdsResponseSchema,
  userListResponseSchema,
  userRevealResponseSchema,
} from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export interface UserListParams {
  readonly page?: number;
  readonly search?: string;
  readonly perPage?: number;
  readonly sort?: ListSortInput;
}

export async function getUsers(params: UserListParams = {}) {
  const sort = listSortQuery(params.sort);
  const outcome = await callApi('/api/users', {
    schema: userListResponseSchema,
    query: {
      page: params.page ?? 1,
      perPage: params.perPage ?? 20,
      search: params.search ?? '',
      sort: sort.sort,
      dir: sort.dir,
    },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...page } = outcome.value;
  return page;
}

export async function listUserIds(search = ''): Promise<number[]> {
  const outcome = await callApi('/api/users/ids', {
    schema: userIdsResponseSchema,
    query: { search },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.ids;
}

export async function getUserEditData(userId: number) {
  const outcome = await callApi(`/api/users/${userId}/edit`, {
    schema: userEditResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...user } = outcome.value;
    return user;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function revealUserPassword(
  userId: number,
): Promise<
  | { success: true; kind: 'bcrypt' }
  | { success: true; kind: 'plaintext'; value: string }
  | { success: false; error: string }
> {
  const outcome = await callApi(`/api/users/${userId}/password-reveal`, {
    method: 'POST',
    schema: userRevealResponseSchema,
  });
  return outcome.ok ? outcome.value : { success: false, error: outcome.error };
}
