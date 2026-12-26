import {
  addMonitorTargetRequestSchema,
  monitorTargetRemoveResponseSchema,
  monitorTargetResponseSchema,
  monitorTestResponseSchema,
  type AddMonitorTargetInput,
  type MonitorTargetMutationResult,
  type MonitorTargetRemoveResult,
  type MonitorTargetTestResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function addMonitorTarget(
  input: AddMonitorTargetInput,
): Promise<MonitorTargetMutationResult> {
  const parsed = addMonitorTargetRequestSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/monitor/targets', {
    method: 'POST',
    body: parsed.data,
    schema: monitorTargetResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: outcome.value.target }
    : { success: false, error: outcome.error };
}

export async function removeMonitorTarget(id: string): Promise<MonitorTargetRemoveResult> {
  const outcome = await callApi(`/api/monitor/targets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    schema: monitorTargetRemoveResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function toggleMonitorTarget(id: string): Promise<MonitorTargetMutationResult> {
  const outcome = await callApi(`/api/monitor/targets/${encodeURIComponent(id)}/toggle`, {
    method: 'POST',
    schema: monitorTargetResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: outcome.value.target }
    : { success: false, error: outcome.error };
}

export async function testMonitorTarget(id: string): Promise<MonitorTargetTestResult> {
  const outcome = await callApi(`/api/monitor/targets/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    schema: monitorTestResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: outcome.value.result }
    : { success: false, error: outcome.error };
}
