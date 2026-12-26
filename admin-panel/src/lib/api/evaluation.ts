import {
  laneActionRequestSchema,
  laneWriteResponseSchema,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export type LaneActionField = 'reason' | 'lane' | 'submissionId' | 'contestId';

export interface LaneActionResult {
  success: boolean;
  error?: string;
  field?: LaneActionField;
}

function fieldFromPayload(payload: unknown): LaneActionField | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const field = (payload as { field?: unknown }).field;
  return field === 'reason' || field === 'lane' || field === 'submissionId' || field === 'contestId'
    ? field
    : undefined;
}

export async function moveEvaluationLane(
  submissionId: number,
  lane: string,
  reason: string,
): Promise<LaneActionResult> {
  const parsed = laneActionRequestSchema.safeParse({ submissionId, lane, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/evaluation/lanes/move', {
    method: 'POST',
    body: parsed.data,
    schema: laneWriteResponseSchema,
  });
  return outcome.ok
    ? { success: true }
    : { success: false, error: outcome.error, field: fieldFromPayload(outcome.payload) };
}
