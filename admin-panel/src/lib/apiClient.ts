/**
 * Compatibility entry for the panel's existing `@/lib/apiClient` imports.
 *
 * Why it is a re-export and not a second client: the typed implementation lives in
 * `@/lib/api/apiClient`, and the cutover step moves every caller onto `request()`, so this file
 * keeps the legacy method names pointing at the one implementation in the meantime.
 */
export {
  apiClient,
  ApiClient,
  API_TIMEOUT_MS,
} from '@/lib/api/apiClient';

export type {
  ApiClientDeps,
  ApiOutcome,
  ApiResponse,
  LegacyRequestOptions,
  TypedRequestOptions,
} from '@/lib/api/apiClient';
