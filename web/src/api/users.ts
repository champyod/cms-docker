import type { ListSort, UsersPage } from '../types';

export interface UsersQuery {
  readonly page: number;
  readonly perPage: number;
  readonly search: string;
  readonly sort: ListSort | null;
}

export class ApiFailure extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiFailure';
    this.status = status;
  }
}

/** The panel's `listSortQuery`: `sort` carries the column key and `dir` the direction. */
export function usersQueryString(query: UsersQuery): string {
  const params = new URLSearchParams({
    page: String(query.page),
    perPage: String(query.perPage),
    search: query.search,
  });
  if (query.sort !== null) {
    params.set('sort', query.sort.key);
    params.set('dir', query.sort.direction);
  }
  return params.toString();
}

function isUsersPage(value: unknown): value is UsersPage {
  if (typeof value !== 'object' || value === null) return false;
  const page = value as Partial<UsersPage>;
  return page.success === true && Array.isArray(page.users) && typeof page.totalPages === 'number';
}

function failureMessage(value: unknown, status: number): string {
  if (typeof value === 'object' && value !== null) {
    const error = (value as { error?: unknown }).error;
    if (typeof error === 'string' && error !== '') return error;
  }
  return `HTTP ${status}`;
}

export async function fetchUsersPage(query: UsersQuery, signal: AbortSignal): Promise<UsersPage> {
  const response = await fetch(`/api/users?${usersQueryString(query)}`, {
    headers: { accept: 'application/json' },
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isUsersPage(body)) {
    throw new ApiFailure(response.status, failureMessage(body, response.status));
  }
  return body;
}
