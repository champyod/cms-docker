import {
  submissionTestcaseDetailResponseSchema,
  type SubmissionTestcaseDetailModel,
} from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

export async function getSubmissionTestcaseDetail(
  submissionId: number,
  testcaseId: number,
): Promise<SubmissionTestcaseDetailModel | null> {
  const outcome = await callApi(`/api/submissions/${submissionId}/testcase/${testcaseId}`, {
    schema: submissionTestcaseDetailResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...detail } = outcome.value;
    return detail;
  }
  throw new Error(outcome.error);
}
