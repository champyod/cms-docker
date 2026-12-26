import {
  activeDeployOperationResponseSchema,
  deployContestRequestSchema,
  deployContestResponseSchema,
  deploySettleResponseSchema,
  type ActiveDeployOperation,
  type DeployContestResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

function alreadyRunningFromPayload(payload: unknown): boolean | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const value = (payload as { alreadyRunning?: unknown }).alreadyRunning;
  return typeof value === 'boolean' ? value : undefined;
}

export async function deployContest(contestId: number): Promise<DeployContestResult> {
  const parsed = deployContestRequestSchema.safeParse({ contestId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/deploy/contest', {
    method: 'POST',
    body: parsed.data,
    schema: deployContestResponseSchema,
  });
  return outcome.ok
    ? {
        success: true,
        operationId: outcome.value.operationId,
        error: outcome.value.error,
        alreadyRunning: outcome.value.alreadyRunning,
      }
    : {
        success: false,
        error: outcome.error,
        alreadyRunning: alreadyRunningFromPayload(outcome.payload),
      };
}

async function readActiveOperation(path: string): Promise<ActiveDeployOperation | null> {
  const outcome = await callApi(path, { schema: activeDeployOperationResponseSchema });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.operation;
}

export function fetchActiveDeployOperation(): Promise<ActiveDeployOperation | null> {
  return readActiveOperation('/api/deploy/operations/active');
}

export function getActiveDeployOperation(): Promise<ActiveDeployOperation | null> {
  return readActiveOperation('/api/deploy/operations/active/recorded');
}

export async function settleDeployOperations(): Promise<void> {
  const outcome = await callApi('/api/deploy/operations/settle', {
    method: 'POST',
    schema: deploySettleResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
}
