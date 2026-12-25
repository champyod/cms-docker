import 'server-only';

import { sessionResponseSchema, type SessionBootstrap } from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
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
