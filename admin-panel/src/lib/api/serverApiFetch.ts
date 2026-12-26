import type { ZodType } from 'zod';

/**
 * The SSR loader's HTTP boundary.
 *
 * Why the browser client is not reused here: a Server Component has no cookies to send through
 * `credentials: 'same-origin'` and must never hit the public hostname, so this helper talks to the
 * internal `cms-admin-api` address, forwards the incoming request's Cookie and request id, and
 * refuses to cache a read that the panel must show fresh.
 */

export const ADMIN_API_INTERNAL_DEFAULT_URL = 'http://cms-admin-api:8889';
export const SERVER_API_TIMEOUT_MS = 10_000;

export class ServerApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ServerApiError';
  }
}

export interface ServerApiFetchOptions<T> {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
  readonly schema?: ZodType<T>;
  /** The incoming request's Cookie header, forwarded unchanged. */
  readonly cookie?: string | null;
  /** The incoming request's X-Request-Id, forwarded so one trace follows the whole read. */
  readonly requestId?: string | null;
  readonly locale?: string;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
}

function resolveInternalBaseUrl(): string {
  const configured = process.env.CMS_ADMIN_API_INTERNAL_URL ?? '';
  return configured === '' ? ADMIN_API_INTERNAL_DEFAULT_URL : configured.replace(/\/+$/, '');
}

export function serverApiUrl(path: string, baseUrl?: string): string {
  const base = (baseUrl ?? resolveInternalBaseUrl()).replace(/\/+$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

export async function serverApiFetch<T>(path: string, options: ServerApiFetchOptions<T>): Promise<T> {
  const timeoutMs = options.timeoutMs ?? SERVER_API_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.requestId) headers['X-Request-Id'] = options.requestId;
  if (options.locale) headers['X-Locale'] = options.locale;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(serverApiUrl(path, options.baseUrl), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (error: unknown) {
    clearTimeout(timer);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ServerApiError(0, `The internal request to ${path} timed out after ${timeoutMs}ms`);
    }
    throw new ServerApiError(0, error instanceof Error ? error.message : 'The internal request failed');
  }
  clearTimeout(timer);

  const text = await response.text().catch(() => '');
  let payload: unknown = {};
  if (text !== '') {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = {};
    }
  }
  if (!response.ok) {
    const record = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
    const message =
      typeof record.error === 'string' && record.error !== ''
        ? record.error
        : `The internal request to ${path} failed with status ${response.status}`;
    throw new ServerApiError(response.status, message, typeof record.code === 'string' ? record.code : undefined);
  }
  if (!options.schema) return payload as T;
  const parsed = options.schema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new ServerApiError(
      response.status,
      `The response from ${path} did not match its contract (${where}${issue?.message ?? 'invalid'})`,
    );
  }
  return parsed.data;
}
