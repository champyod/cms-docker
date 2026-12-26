import {
  workersConfigResponseSchema,
  workersConfigUpdateRequestSchema,
  workersConfigUpdateResponseSchema,
  workersLiveStatusResponseSchema,
  type WorkerConfigRead,
  type WorkerConfigUpdateResult,
  type WorkersLiveStatus,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function getWorkers(): Promise<WorkerConfigRead> {
  const outcome = await callApi('/api/workers/config', {
    schema: workersConfigResponseSchema,
  });
  return outcome.ok
    ? { workers: outcome.value.workers, error: outcome.value.error }
    : { workers: [], error: outcome.error };
}

export async function updateWorkers(
  workers: readonly { readonly host: string; readonly port: number }[],
): Promise<WorkerConfigUpdateResult> {
  const parsed = workersConfigUpdateRequestSchema.safeParse({ workers });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/workers/config', {
    method: 'PUT',
    body: parsed.data,
    schema: workersConfigUpdateResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function getWorkersLiveStatus(): Promise<WorkersLiveStatus> {
  const outcome = await callApi('/api/workers/live', {
    schema: workersLiveStatusResponseSchema,
  });
  return outcome.ok
    ? {
        forbidden: outcome.value.forbidden,
        canManage: outcome.value.canManage,
        workers: outcome.value.workers,
        error: outcome.value.error,
      }
    : { forbidden: true, canManage: false, workers: [], error: null };
}
