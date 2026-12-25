import { cookies, headers } from 'next/headers';

import { serverApiFetch, type ServerApiFetchOptions } from '@/lib/api/serverApiFetch';

export interface ServerApiRequestOptions<T>
  extends Omit<ServerApiFetchOptions<T>, 'cookie' | 'requestId' | 'locale'> {
  readonly locale?: string;
  readonly query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
}

function querySuffix(query: ServerApiRequestOptions<unknown>['query']): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

/**
 * The SSR loader's one entry point: forwards the incoming request's Cookie, X-Request-Id and
 * locale to the internal admin API, so a page read keeps the caller's identity and trace.
 */
export async function serverApiRequest<T>(
  path: string,
  options: ServerApiRequestOptions<T>,
): Promise<T> {
  const { query, ...fetchOptions } = options;
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const cookie = cookieStore
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  return serverApiFetch<T>(`${path}${querySuffix(query)}`, {
    ...fetchOptions,
    cookie: cookie === '' ? null : cookie,
    requestId: headerStore.get('x-request-id'),
    locale: options.locale ?? headerStore.get('x-locale') ?? undefined,
  });
}
