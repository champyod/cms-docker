import {
  batchCommentReportResponseSchema,
  batchRecalcPreviewResponseSchema,
  batchRecalcReportResponseSchema,
  submissionBatchCommentRequestSchema,
  submissionBatchOfficialRequestSchema,
  submissionBatchOfficialResponseSchema,
  submissionBatchRecalcRequestSchema,
  submissionCommentRequestSchema,
  submissionRecalcRequestSchema,
  submissionRecalcResponseSchema,
  submissionTestcaseDetailResponseSchema,
  submissionWriteResponseSchema,
  type BatchCommentReport,
  type BatchRecalcPreview,
  type BatchRecalcReport,
  type BatchRecalcScope,
  type RecalcOptions,
  type RecalcType,
  type SubmissionTestcaseDetailModel,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';

const SUBMISSIONS = '/api/submissions';

export async function getSubmissionTestcaseDetail(
  submissionId: number,
  testcaseId: number,
): Promise<SubmissionTestcaseDetailModel | null> {
  const outcome = await callApi(`${SUBMISSIONS}/${submissionId}/testcase/${testcaseId}`, {
    schema: submissionTestcaseDetailResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...detail } = outcome.value;
    return detail;
  }
  throw new Error(outcome.error);
}

export async function updateSubmissionComment(
  submissionId: number,
  comment: string,
): Promise<EndpointSimpleResult> {
  const parsed = submissionCommentRequestSchema.safeParse({ comment });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${SUBMISSIONS}/${submissionId}/comment`, {
    method: 'POST',
    body: parsed.data,
    schema: submissionWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function toggleSubmissionOfficial(
  submissionId: number,
  reason?: string,
): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`${SUBMISSIONS}/${submissionId}/official`, {
    method: 'POST',
    body: reason === undefined ? {} : { reason },
    schema: submissionWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function setSubmissionOfficial(
  ids: readonly number[],
  official: boolean,
  reason?: string,
): Promise<EndpointSimpleResult & { updated: number }> {
  const parsed = submissionBatchOfficialRequestSchema.safeParse({ ids, official });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error), updated: 0 };
  const outcome = await callApi(`${SUBMISSIONS}/batch/official`, {
    method: 'POST',
    body: reason === undefined ? parsed.data : { ...parsed.data, reason },
    schema: submissionBatchOfficialResponseSchema,
  });
  return outcome.ok
    ? { success: true, updated: outcome.value.updated }
    : { success: false, error: outcome.error, updated: 0 };
}

export async function recalculateSubmission(
  submissionId: number,
  type: RecalcType,
  options: RecalcOptions,
): Promise<EndpointSimpleResult & { message?: string; datasetId?: number | null; timedOut?: boolean }> {
  const parsed = submissionRecalcRequestSchema.safeParse({ type, options });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${SUBMISSIONS}/${submissionId}/recalculate`, {
    method: 'POST',
    body: parsed.data,
    schema: submissionRecalcResponseSchema,
  });
  if (!outcome.ok) return { success: false, error: outcome.error };
  const { success: _success, ...result } = outcome.value;
  return { success: true, ...result };
}

async function previewTarget(path: string, target: unknown): Promise<BatchRecalcPreview> {
  const outcome = await callApi(path, {
    method: 'POST',
    body: target,
    schema: batchRecalcPreviewResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...preview } = outcome.value;
  return preview;
}

export async function previewBatchRecalculation(scope: BatchRecalcScope): Promise<BatchRecalcPreview> {
  return previewTarget(`${SUBMISSIONS}/batch/recalculate/preview`, { kind: 'scope', scope });
}

export async function previewRecalculationByIds(ids: readonly number[]): Promise<BatchRecalcPreview> {
  return previewTarget(`${SUBMISSIONS}/batch/recalculate/preview`, { kind: 'ids', ids });
}

async function runBatchRecalc(
  target: { kind: 'scope'; scope: BatchRecalcScope } | { kind: 'ids'; ids: readonly number[] },
  type: RecalcType,
  options: RecalcOptions,
): Promise<BatchRecalcReport> {
  const parsed = submissionBatchRecalcRequestSchema.safeParse({ ...target, type, options });
  if (!parsed.success) {
    return {
      processed: 0,
      succeeded: 0,
      failed: 0,
      capped: false,
      outcomes: [],
      error: firstIssueMessage(parsed.error),
    };
  }
  const outcome = await callApi(`${SUBMISSIONS}/batch/recalculate`, {
    method: 'POST',
    body: parsed.data,
    schema: batchRecalcReportResponseSchema,
  });
  if (!outcome.ok) {
    return { processed: 0, succeeded: 0, failed: 0, capped: false, outcomes: [], error: outcome.error };
  }
  const { success: _success, ...report } = outcome.value;
  return report;
}

export async function recalculateSubmissions(
  scope: BatchRecalcScope,
  type: RecalcType,
  options: RecalcOptions,
): Promise<BatchRecalcReport> {
  return runBatchRecalc({ kind: 'scope', scope }, type, options);
}

export async function recalculateSubmissionIds(
  ids: readonly number[],
  type: RecalcType,
  options: RecalcOptions,
): Promise<BatchRecalcReport> {
  return runBatchRecalc({ kind: 'ids', ids }, type, options);
}

export async function previewCommentApplication(scope: BatchRecalcScope): Promise<BatchRecalcPreview> {
  return previewTarget(`${SUBMISSIONS}/batch/comment/preview`, { kind: 'scope', scope });
}

export async function previewCommentApplicationByIds(ids: readonly number[]): Promise<BatchRecalcPreview> {
  return previewTarget(`${SUBMISSIONS}/batch/comment/preview`, { kind: 'ids', ids });
}

async function applyCommentTarget(
  target: { kind: 'scope'; scope: BatchRecalcScope } | { kind: 'ids'; ids: readonly number[] },
  comment: string,
): Promise<BatchCommentReport> {
  const parsed = submissionBatchCommentRequestSchema.safeParse({ ...target, comment });
  if (!parsed.success) {
    return {
      processed: 0,
      updated: 0,
      failed: 0,
      capped: false,
      outcomes: [],
      error: firstIssueMessage(parsed.error),
    };
  }
  const outcome = await callApi(`${SUBMISSIONS}/batch/comment`, {
    method: 'POST',
    body: parsed.data,
    schema: batchCommentReportResponseSchema,
  });
  if (!outcome.ok) {
    return { processed: 0, updated: 0, failed: 0, capped: false, outcomes: [], error: outcome.error };
  }
  const { success: _success, ...report } = outcome.value;
  return report;
}

export async function applyCommentToSubmissions(
  scope: BatchRecalcScope,
  comment: string,
): Promise<BatchCommentReport> {
  return applyCommentTarget({ kind: 'scope', scope }, comment);
}

export async function applyCommentToSubmissionIds(
  ids: readonly number[],
  comment: string,
): Promise<BatchCommentReport> {
  return applyCommentTarget({ kind: 'ids', ids }, comment);
}
