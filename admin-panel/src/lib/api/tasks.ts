import {
  taskBatchAssignRequestSchema,
  taskBatchAssignResponseSchema,
  taskCreateResponseSchema,
  taskDatasetsResponseSchema,
  taskListResponseSchema,
  taskSettingsResponseSchema,
  taskWriteResponseSchema,
  type TaskData,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export interface TaskListParams {
  readonly page?: number;
  readonly search?: string;
  readonly sort?: ListSortInput;
}

export async function getTasks(params: TaskListParams = {}) {
  const sort = listSortQuery(params.sort);
  const outcome = await callApi('/api/tasks', {
    schema: taskListResponseSchema,
    query: {
      page: params.page ?? 1,
      search: params.search ?? '',
      sort: sort.sort,
      dir: sort.dir,
    },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  const { success: _success, ...page } = outcome.value;
  return page;
}

export async function getTaskSettings(taskId: number) {
  const outcome = await callApi(`/api/tasks/${taskId}/settings`, {
    schema: taskSettingsResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...data } = outcome.value;
    return data;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function getTaskDatasets(taskId: number) {
  const outcome = await callApi(`/api/tasks/${taskId}/datasets`, {
    schema: taskDatasetsResponseSchema,
  });
  if (outcome.ok) {
    const { success: _success, ...data } = outcome.value;
    return data;
  }
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}

export async function createTask(
  data: TaskData,
): Promise<{ success: true; id?: number } | { success: false; error: string }> {
  const outcome = await callApi('/api/tasks', {
    method: 'POST',
    body: data,
    schema: taskCreateResponseSchema,
  });
  return outcome.ok ? { success: true, id: outcome.value.id } : { success: false, error: outcome.error };
}

export async function updateTask(taskId: number, data: TaskData): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/tasks/${taskId}`, {
    method: 'PUT',
    body: data,
    schema: taskWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function deleteTask(taskId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/tasks/${taskId}`, {
    method: 'DELETE',
    schema: taskWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function batchAssignTasks(
  taskIds: readonly number[],
  contestIds: readonly number[],
): Promise<EndpointSimpleResult & { assignedCount?: number }> {
  const parsed = taskBatchAssignRequestSchema.safeParse({ action: 'assign', taskIds, contestIds });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/tasks/batch', {
    method: 'POST',
    body: parsed.data,
    schema: taskBatchAssignResponseSchema,
  });
  return outcome.ok
    ? { success: true, assignedCount: outcome.value.assignedCount }
    : { success: false, error: outcome.error };
}
