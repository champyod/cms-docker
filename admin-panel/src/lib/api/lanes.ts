import {
  laneAssignmentRequestSchema,
  laneRuleCreateRequestSchema,
  laneRuleCreateResponseSchema,
  laneUpdateRequestSchema,
  laneUpdateResponseSchema,
  laneWorkerRequestSchema,
  lanesBoardResponseSchema,
  lanesWriteResponseSchema,
  type LaneRecord,
  type LaneRule,
  type LaneRuleCreateRequest,
  type LaneUpdateRequest,
  type LanesBoardData,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

class LanesRequestError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code: string | undefined) {
    super(message);
    this.name = 'LanesRequestError';
    this.code = code;
  }
}

function refusal(outcome: { error?: string; code?: string }): Error {
  return new LanesRequestError(outcome.error ?? 'The request was refused', outcome.code);
}

export async function getLanesBoard(): Promise<LanesBoardData> {
  const outcome = await callApi('/api/lanes/board', { schema: lanesBoardResponseSchema });
  if (!outcome.ok) throw refusal(outcome);
  return outcome.value.board;
}

export async function createLaneRule(
  laneId: number,
  input: LaneRuleCreateRequest,
): Promise<LaneRule> {
  const parsed = laneRuleCreateRequestSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi(`/api/lanes/${laneId}/rules`, {
    method: 'POST',
    body: parsed.data,
    schema: laneRuleCreateResponseSchema,
  });
  if (!outcome.ok) throw refusal(outcome);
  return outcome.value.rule;
}

export async function deleteLaneRule(ruleId: number): Promise<void> {
  const outcome = await callApi(`/api/lanes/rules/${ruleId}`, {
    method: 'DELETE',
    schema: lanesWriteResponseSchema,
  });
  if (!outcome.ok) throw refusal(outcome);
}

export async function updateLane(laneId: number, update: LaneUpdateRequest): Promise<LaneRecord> {
  const parsed = laneUpdateRequestSchema.safeParse(update);
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi(`/api/lanes/${laneId}`, {
    method: 'PATCH',
    body: parsed.data,
    schema: laneUpdateResponseSchema,
  });
  if (!outcome.ok) throw refusal(outcome);
  return outcome.value.lane;
}

export async function assignLaneWorker(
  laneId: number,
  workerServiceId: number,
  assigned: boolean,
): Promise<void> {
  const parsed = laneWorkerRequestSchema.safeParse({ workerServiceId, assigned });
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi(`/api/lanes/${laneId}/workers`, {
    method: 'POST',
    body: parsed.data,
    schema: lanesWriteResponseSchema,
  });
  if (!outcome.ok) throw refusal(outcome);
}

export async function assignSubmissionToLane(
  submissionId: number,
  laneId: number | null,
): Promise<void> {
  const parsed = laneAssignmentRequestSchema.safeParse({ laneId });
  if (!parsed.success) throw new Error(firstIssueMessage(parsed.error));
  const outcome = await callApi(`/api/lanes/assignments/${submissionId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: lanesWriteResponseSchema,
  });
  if (!outcome.ok) throw refusal(outcome);
}
