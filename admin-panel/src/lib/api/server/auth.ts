import { sessionResponseSchema, type SessionBootstrap } from '@/lib/api/contracts';
import {
  SERVER_API_TIMEOUT_MS,
  ServerApiError,
  serverApiUrl,
} from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

/**
 * The one session read the shell trusts: the admin API names the signed-in admin and their fresh
 * permission keys. A 401 or 403 is an anonymous caller, which the caller renders as a login redirect.
 */
export async function loadSessionBootstrap(): Promise<SessionBootstrap | null> {
  try {
    return await serverApiRequest('/api/auth/session', { schema: sessionResponseSchema });
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
}

/**
 * Asks the admin API to end the session and relays the cookies it clears.
 *
 * Why a raw fetch: the logout answer's value is its Set-Cookie headers, which the typed JSON
 * boundary discards. A failed remote logout still lets the caller clear the local cookie.
 */
export async function logoutRemoteSession(
  cookie: string | null,
  requestId: string | null,
): Promise<string[]> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cookie !== null && cookie !== '') headers.Cookie = cookie;
  if (requestId !== null && requestId !== '') headers['X-Request-Id'] = requestId;
  try {
    const response = await fetch(serverApiUrl('/api/auth/logout'), {
      method: 'POST',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(SERVER_API_TIMEOUT_MS),
    });
    return response.headers.getSetCookie();
  } catch {
    return [];
  }
}
