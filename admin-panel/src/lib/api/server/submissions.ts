import type { ZodType } from 'zod';

import {
  submissionEvaluationResponseSchema,
  submissionJudgingStateResponseSchema,
  submissionLogsResponseSchema,
  submissionPreviousResponseSchema,
  submissionResultsResponseSchema,
  submissionSourceResponseSchema,
  submissionSummaryResponseSchema,
  submissionTestcaseDetailResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

async function readSubmissionResource<T extends { success: true }>(
  submissionId: number,
  resource: string,
  schema: ZodType<T>,
): Promise<Omit<T, 'success'> | null> {
  try {
    const body = await serverApiRequest(`/api/submissions/${submissionId}/${resource}`, { schema });
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadSubmissionSummary(submissionId: number) {
  return readSubmissionResource(submissionId, 'summary', submissionSummaryResponseSchema);
}

export async function loadSubmissionResults(submissionId: number) {
  return readSubmissionResource(submissionId, 'results', submissionResultsResponseSchema);
}

export async function loadSubmissionLogs(submissionId: number) {
  return readSubmissionResource(submissionId, 'logs', submissionLogsResponseSchema);
}

export async function loadSubmissionEvaluation(submissionId: number) {
  return readSubmissionResource(submissionId, 'evaluation', submissionEvaluationResponseSchema);
}

export async function loadSubmissionSource(submissionId: number) {
  try {
    const body = await serverApiRequest(`/api/submissions/${submissionId}/source`, {
      schema: submissionSourceResponseSchema,
    });
    if (body.sourceReadable) {
      const { success: _success, ...data } = body;
      return data;
    }
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadSubmissionPrevious(submissionId: number) {
  return readSubmissionResource(submissionId, 'previous', submissionPreviousResponseSchema);
}

export async function loadSubmissionJudgingState(submissionId: number) {
  return readSubmissionResource(submissionId, 'judging-state', submissionJudgingStateResponseSchema);
}

export async function loadSubmissionTestcaseDetail(submissionId: number, testcaseId: number) {
  try {
    const body = await serverApiRequest(`/api/submissions/${submissionId}/testcase/${testcaseId}`, {
      schema: submissionTestcaseDetailResponseSchema,
    });
    if (body.testcaseReadable) {
      const { success: _success, ...data } = body;
      return data;
    }
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}
