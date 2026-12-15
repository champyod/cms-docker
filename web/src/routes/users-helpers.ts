import { ApiFailure } from '../api/users';
import type { ListSort, UsersPage } from '../types';

export function nextSort(current: ListSort | null, key: string): ListSort | null {
  if (current === null || current.key !== key) return { key, direction: 'asc' };
  if (current.direction === 'asc') return { key, direction: 'desc' };
  return null;
}

export function describeFailure(cause: unknown): string {
  if (cause instanceof ApiFailure) {
    if (cause.status === 401) return 'Unauthorized — the API needs a signed-in session';
    return `Request failed: ${cause.message}`;
  }
  return 'The Rust API did not answer';
}

export function pageLabel(result: UsersPage | null, page: number): string {
  if (result === null) return `Page ${page}`;
  return `Page ${result.currentPage} of ${result.totalPages} — ${result.total} users`;
}
