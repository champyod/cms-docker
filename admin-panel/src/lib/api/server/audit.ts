import { submissionHistoryResponseSchema, type SubmissionHistoryResult } from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadSubmissionHistory(submissionId: number): Promise<SubmissionHistoryResult> {
  try {
    const body = await serverApiRequest(`/api/audit/submissions/${submissionId}`, {
      schema: submissionHistoryResponseSchema,
    });
    return { success: true, data: body.data };
  } catch (error) {
    if (error instanceof ServerApiError) return { success: false, error: error.message };
    throw error;
  }
}
