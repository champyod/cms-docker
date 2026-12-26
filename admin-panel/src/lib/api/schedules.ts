import {
  backupLocationOptionsResponseSchema,
  backupRunListResponseSchema,
  scheduleInputSchema,
  scheduleListResponseSchema,
  scheduleMutationResponseSchema,
  scheduleSettleRequestSchema,
  scheduleUpdateSchema,
  type LocationOptionsResult,
  type RunListResult,
  type ScheduleListResult,
  type ScheduleMutationResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export interface CreateScheduleInput {
  readonly name: string;
  readonly tables: readonly string[];
  readonly intervalMins: number;
  readonly locationId?: string | null;
}

export interface ChangeScheduleInput {
  readonly name?: string;
  readonly tables?: readonly string[];
  readonly intervalMins?: number;
  readonly enabled?: boolean;
  readonly locationId?: string | null;
}

function mutationResult(outcome: {
  ok: boolean;
  error?: string;
  value?: { schedule?: ScheduleMutationResult['schedule']; message?: string; warnings?: readonly string[] };
}): ScheduleMutationResult {
  return outcome.ok
    ? {
        success: true,
        schedule: outcome.value?.schedule,
        message: outcome.value?.message,
        warnings: outcome.value?.warnings,
      }
    : { success: false, error: outcome.error ?? 'The request was refused' };
}

export async function listSchedules(): Promise<ScheduleListResult> {
  const outcome = await callApi('/api/backup-schedules', { schema: scheduleListResponseSchema });
  return outcome.ok
    ? { success: true, schedules: outcome.value.schedules }
    : { success: false, error: outcome.error };
}

export async function listBackupLocationOptions(): Promise<LocationOptionsResult> {
  const outcome = await callApi('/api/backup-locations', {
    schema: backupLocationOptionsResponseSchema,
  });
  return outcome.ok
    ? { success: true, options: outcome.value.options, defaultId: outcome.value.defaultId }
    : { success: false, error: outcome.error };
}

export async function createSchedule(input: CreateScheduleInput): Promise<ScheduleMutationResult> {
  const parsed = scheduleInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/backup-schedules', {
    method: 'POST',
    body: parsed.data,
    schema: scheduleMutationResponseSchema,
  });
  return mutationResult(outcome);
}

export async function updateSchedule(
  id: string,
  update: ChangeScheduleInput,
): Promise<ScheduleMutationResult> {
  const parsed = scheduleUpdateSchema.safeParse(update);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/backup-schedules/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: parsed.data,
    schema: scheduleMutationResponseSchema,
  });
  return mutationResult(outcome);
}

export async function toggleSchedule(id: string): Promise<ScheduleMutationResult> {
  const outcome = await callApi(`/api/backup-schedules/${encodeURIComponent(id)}/toggle`, {
    method: 'POST',
    schema: scheduleMutationResponseSchema,
  });
  return mutationResult(outcome);
}

export async function deleteSchedule(id: string): Promise<ScheduleMutationResult> {
  const outcome = await callApi(`/api/backup-schedules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    schema: scheduleMutationResponseSchema,
  });
  return mutationResult(outcome);
}

export async function listRuns(limit = 50): Promise<RunListResult> {
  const outcome = await callApi('/api/backup-schedules/runs', {
    schema: backupRunListResponseSchema,
    query: { limit },
  });
  return outcome.ok
    ? { success: true, runs: outcome.value.runs }
    : { success: false, error: outcome.error };
}

export async function settleRun(runId: string, note?: string): Promise<ScheduleMutationResult> {
  const parsed = scheduleSettleRequestSchema.safeParse(note === undefined ? {} : { note });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/backup-schedules/runs/${encodeURIComponent(runId)}/settle`, {
    method: 'POST',
    body: parsed.data,
    schema: scheduleMutationResponseSchema,
  });
  return mutationResult(outcome);
}
