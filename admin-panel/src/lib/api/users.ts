import {
  userBatchResponseSchema,
  userBulkRequestSchema,
  userBulkResponseSchema,
  userDeleteResponseSchema,
  userEditResponseSchema,
  userIdsResponseSchema,
  userListResponseSchema,
  userRevealResponseSchema,
  userWritePayloadSchema,
  userWriteResponseSchema,
  type SafeUser,
  type UserBatchResult,
  type UserBulkResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';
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

export async function createUser(
  payload: Record<string, unknown>,
): Promise<{ success: true; user: SafeUser } | { success: false; error: string }> {
  const parsed = userWritePayloadSchema.safeParse(payload);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/users', {
    method: 'POST',
    body: parsed.data,
    schema: userWriteResponseSchema,
  });
  return outcome.ok ? { success: true, user: outcome.value.user } : { success: false, error: outcome.error };
}

export async function updateUser(
  userId: number,
  payload: Record<string, unknown>,
): Promise<{ success: true; user: SafeUser } | { success: false; error: string }> {
  const parsed = userWritePayloadSchema.safeParse(payload);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/users/${userId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: userWriteResponseSchema,
  });
  return outcome.ok ? { success: true, user: outcome.value.user } : { success: false, error: outcome.error };
}

export async function deleteUser(userId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/users/${userId}`, {
    method: 'DELETE',
    schema: userDeleteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function batchUsers(payload: Record<string, unknown>): Promise<UserBatchResult> {
  const outcome = await callApi('/api/users/batch', {
    method: 'POST',
    body: payload,
    schema: userBatchResponseSchema,
  });
  if (!outcome.ok) return { success: false, error: outcome.error };
  const { success: _success, ...data } = outcome.value;
  return { success: true, ...data };
}

export async function bulkCreateUsers(payload: Record<string, unknown>): Promise<UserBulkResult> {
  const parsed = userBulkRequestSchema.safeParse(payload);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/users/bulk', {
    method: 'POST',
    body: parsed.data,
    schema: userBulkResponseSchema,
  });
  if (!outcome.ok) return { success: false, error: outcome.error };
  const { success: _success, ...data } = outcome.value;
  return { success: true, ...data };
}
