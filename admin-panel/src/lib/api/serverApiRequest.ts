import 'server-only';

import { cookies, headers } from 'next/headers';

import { serverApiFetch, type ServerApiFetchOptions } from '@/lib/api/serverApiFetch';

export interface ServerApiRequestOptions<T>
  extends Omit<ServerApiFetchOptions<T>, 'cookie' | 'requestId' | 'locale'> {
  readonly locale?: string;
}

/**
 * The SSR loader's one entry point: forwards the incoming request's Cookie, X-Request-Id and
 * locale to the internal admin API, so a page read keeps the caller's identity and trace.
 */
export async function serverApiRequest<T>(
  path: string,
  options: ServerApiRequestOptions<T>,
): Promise<T> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const cookie = cookieStore
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  return serverApiFetch<T>(path, {
    ...options,
    cookie: cookie === '' ? null : cookie,
    requestId: headerStore.get('x-request-id'),
    locale: options.locale ?? headerStore.get('x-locale') ?? undefined,
  });
}
