import type { ZodType } from 'zod';

import { authCoordinator, type AuthCoordinator } from '@/lib/auth/authCoordinator';
import { withBasePath } from '@/lib/base-path';

/**
 * The typed REST client.
 *
 * Why it keeps the legacy `ApiResponse` surface beside the typed outcome: the panel's existing
 * components read `result.contests` off the envelope, and migrating every one of them is a
 * separate cutover step. New callers take `request()` with a schema and get a discriminated
 * outcome; nothing new should take the untyped path.
 */

export const API_TIMEOUT_MS = 15_000;

export interface ApiResponse<T = unknown> {
  success: boolean;
  error?: string;
  data?: T;
  errors?: unknown;
  code?: string;
  [key: string]: unknown;
}

export type ApiOutcome<T> =
  | { readonly ok: true; readonly value: T; readonly status: number }
  | {
      readonly ok: false;
      readonly error: string;
      readonly status: number;
      readonly code?: string;
      readonly errors?: unknown;
      /** The parsed error body, for a caller that maps a contract-specific failure shape. */
      readonly payload?: unknown;
    };

interface RawResponse {
  readonly status: number;
  readonly body: unknown;
  readonly ok: boolean;
  readonly failure?: string;
}

export interface TypedRequestOptions<T> {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON-serialized unless it is FormData. */
  readonly body?: unknown;
  readonly schema: ZodType<T>;
  readonly timeoutMs?: number;
  /** Skips the 401 refresh retry. The refresh call itself must set this. */
  readonly skipAuthRefresh?: boolean;
  /** Returns the 401 body as a normal failure; for login, where a 401 is a wrong password. */
  readonly skipAuthHandling?: boolean;
  readonly signal?: AbortSignal;
  readonly headers?: Record<string, string>;
}

export interface LegacyRequestOptions {
  readonly method?: string;
  readonly body?: unknown;
  readonly timeoutMs?: number;
  readonly skipAuthRefresh?: boolean;
  readonly skipAuthHandling?: boolean;
  readonly signal?: AbortSignal;
  readonly headers?: Record<string, string>;
}

export interface ApiClientDeps {
  readonly fetch?: (input: string, init: RequestInit) => Promise<Response>;
  readonly auth?: Pick<AuthCoordinator, 'handleUnauthorized' | 'expireSession'>;
  readonly timeoutMs?: number;
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== 'undefined' && value instanceof FormData;
}

function parseBody(text: string): unknown {
  if (text === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function failureMessage(payload: unknown, status: number): string {
  if (typeof payload === 'object' && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (typeof record.error === 'string' && record.error !== '') return record.error;
  }
  return `HTTP error! status: ${status}`;
}

function failureDetails(payload: unknown): { code?: string; errors?: unknown } {
  if (typeof payload !== 'object' || payload === null) return {};
  const record = payload as Record<string, unknown>;
  return {
    code: typeof record.code === 'string' ? record.code : undefined,
    errors: record.errors,
  };
}

export class ApiClient {
  constructor(private readonly deps: ApiClientDeps = {}) {}

  private auth(): Pick<AuthCoordinator, 'handleUnauthorized' | 'expireSession'> {
    return this.deps.auth ?? authCoordinator;
  }

  private resolveFetch(): (input: string, init: RequestInit) => Promise<Response> {
    return this.deps.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async send(
    path: string,
    options: LegacyRequestOptions,
    retryOnUnauthorized = true,
  ): Promise<RawResponse> {
    const timeoutMs = options.timeoutMs ?? this.deps.timeoutMs ?? API_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onExternalAbort = (): void => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const headers: Record<string, string> = { ...options.headers };
    if (options.body !== undefined && !isFormData(options.body)) {
      headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
    }
    if (!('Accept' in headers)) headers.Accept = 'application/json';

    let response: Response;
    try {
      response = await this.resolveFetch()(withBasePath(path), {
        method: options.method ?? 'GET',
        credentials: 'same-origin',
        headers,
        body:
          options.body === undefined ? undefined : isFormData(options.body) ? options.body : JSON.stringify(options.body),
        signal: controller.signal,
      });
    } catch (error: unknown) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
      const message = timedOut
        ? `Request timed out after ${timeoutMs}ms`
        : error instanceof Error
          ? error.message
          : 'Network error occurred';
      return { status: 0, body: {}, ok: false, failure: message || 'Network error occurred' };
    }
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);

    const text = await response.text().catch(() => '');
    const body = parseBody(text);
    if (response.status === 401 && options.skipAuthHandling !== true) {
      if (retryOnUnauthorized && !options.skipAuthRefresh) {
        const outcome = await this.auth().handleUnauthorized();
        if (outcome.refreshed) return this.send(path, options, false);
        return { status: 401, body, ok: false, failure: failureMessage(body, 401) };
      }
      this.auth().expireSession();
      return { status: 401, body, ok: false, failure: failureMessage(body, 401) };
    }
    if (!response.ok) {
      return { status: response.status, body, ok: false, failure: failureMessage(body, response.status) };
    }
    return { status: response.status, body, ok: true };
  }

  async request<T>(path: string, options: TypedRequestOptions<T>): Promise<ApiOutcome<T>> {
    const raw = await this.send(path, {
      method: options.method,
      body: options.body,
      timeoutMs: options.timeoutMs,
      skipAuthRefresh: options.skipAuthRefresh,
      skipAuthHandling: options.skipAuthHandling,
      signal: options.signal,
      headers: options.headers,
    });
    if (!raw.ok) {
      const details = failureDetails(raw.body);
      return {
        ok: false,
        error: raw.failure ?? 'Request failed',
        status: raw.status,
        code: details.code,
        errors: details.errors,
        payload: raw.body,
      };
    }
    const parsed = options.schema.safeParse(raw.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return {
        ok: false,
        error: `The response from ${path} did not match its contract (${where}${issue?.message ?? 'invalid'})`,
        status: raw.status,
      };
    }
    return { ok: true, value: parsed.data, status: raw.status };
  }

  private async legacy<T>(path: string, options: LegacyRequestOptions): Promise<ApiResponse<T>> {
    const raw = await this.send(path, options);
    if (!raw.ok) {
      const details = failureDetails(raw.body);
      return {
        success: false,
        error: raw.failure ?? 'Request failed',
        errors: details.errors,
        ...(details.code ? { code: details.code } : {}),
      };
    }
    const body = raw.body;
    if (typeof body === 'object' && body !== null) return body as ApiResponse<T>;
    return { success: true, data: body as T };
  }

  get<T = unknown>(path: string, options: Omit<LegacyRequestOptions, 'method' | 'body'> = {}): Promise<ApiResponse<T>> {
    return this.legacy<T>(path, { ...options, method: 'GET' });
  }

  post<T = unknown>(path: string, body: unknown, options: Omit<LegacyRequestOptions, 'method' | 'body'> = {}): Promise<ApiResponse<T>> {
    return this.legacy<T>(path, { ...options, method: 'POST', body });
  }

  postFormData<T = unknown>(path: string, formData: FormData, options: Omit<LegacyRequestOptions, 'method' | 'body'> = {}): Promise<ApiResponse<T>> {
    return this.legacy<T>(path, { ...options, method: 'POST', body: formData });
  }

  put<T = unknown>(path: string, body: unknown, options: Omit<LegacyRequestOptions, 'method' | 'body'> = {}): Promise<ApiResponse<T>> {
    return this.legacy<T>(path, { ...options, method: 'PUT', body });
  }

  delete<T = unknown>(path: string, options: Omit<LegacyRequestOptions, 'method' | 'body'> = {}): Promise<ApiResponse<T>> {
    return this.legacy<T>(path, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
