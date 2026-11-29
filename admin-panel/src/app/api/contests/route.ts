import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { apiError, apiSuccess, verifyApiPermission } from '@/lib/api-utils';
import { ACTION_PERMISSIONS } from '@/lib/permission-engine';
import * as contestService from '@/lib/services/contests';

export async function POST(req: NextRequest): Promise<Response> {
  // Why before the body: a parser that runs first answers an anonymous malformed request with a
  // 500, so an unauthenticated caller learns the route parses and cannot be told to sign in (F-206).
  const { authorized, response } = await verifyApiPermission(ACTION_PERMISSIONS.createContest);
  if (!authorized) return response;

  try {
    const data = await req.json();
    const result = await contestService.createContest(data);
    if (!result.success) {
      return apiError({
        message: result.error ?? 'Validation failed',
        errors: result.errors,
        status: 400,
      });
    }
    revalidatePath('/[locale]/contests', 'page');
    return apiSuccess({ message: 'Contest created successfully' });
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string };
    if (err.status === 401 || err.status === 403) {
      return apiError({ message: err.message, status: err.status });
    }
    return apiError(error);
  }
}
