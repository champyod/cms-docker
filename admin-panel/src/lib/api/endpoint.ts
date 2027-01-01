import type { ZodType } from 'zod';

import { apiClient, type ApiOutcome } from '@/lib/api/apiClient';

export interface CallApiOptions<T> {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
  readonly schema: ZodType<T>;
  readonly query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly skipAuthHandling?: boolean;
  readonly signal?: AbortSignal;
}

export type EndpointResult<T> = { success: true; data: T } | { success: false; error: string };
export type EndpointSimpleResult = { success: true } | { success: false; error: string };

export function buildQueryString(
  params: Readonly<Record<string, string | number | boolean | null | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

export async function callApi<T>(path: string, options: CallApiOptions<T>): Promise<ApiOutcome<T>> {
  return apiClient.request(`${path}${buildQueryString(options.query ?? {})}`, {
    method: options.method ?? 'GET',
    body: options.body,
    schema: options.schema,
    skipAuthHandling: options.skipAuthHandling,
    signal: options.signal,
  });
}

export function firstIssueMessage(error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> }): string {
  const issue = error.issues[0];
  const where = issue !== undefined && issue.path.length > 0 ? `${issue.path.map(String).join('.')}: ` : '';
  return `${where}${issue?.message ?? 'Invalid request'}`;
}
