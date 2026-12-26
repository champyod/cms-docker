import type { ZodType } from 'zod';

import {
  taskDatasetsResponseSchema,
  taskDetailSummaryResponseSchema,
  taskFilesResponseSchema,
  taskListResponseSchema,
  taskOverviewResponseSchema,
  taskSettingsResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export interface TaskListQuery {
  readonly page?: number;
  readonly search?: string;
  readonly sort?: ListSortInput;
}

export async function loadTasksPage(query: TaskListQuery = {}) {
  const sort = listSortQuery(query.sort);
  const page = await serverApiRequest('/api/tasks', {
    schema: taskListResponseSchema,
    query: {
      page: query.page ?? 1,
      search: query.search ?? '',
      sort: sort.sort,
      dir: sort.dir,
    },
  });
  return { tasks: page.tasks, totalPages: page.totalPages };
}

async function readTaskResource<T extends { success: true }>(
  taskId: number,
  resource: string,
  schema: ZodType<T>,
): Promise<Omit<T, 'success'> | null> {
  try {
    const body = await serverApiRequest(`/api/tasks/${taskId}/${resource}`, { schema });
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadTaskSummary(taskId: number) {
  return readTaskResource(taskId, 'summary', taskDetailSummaryResponseSchema);
}

export async function loadTaskOverview(taskId: number) {
  return readTaskResource(taskId, 'overview', taskOverviewResponseSchema);
}

export async function loadTaskDatasets(taskId: number) {
  return readTaskResource(taskId, 'datasets', taskDatasetsResponseSchema);
}

export async function loadTaskFiles(taskId: number) {
  return readTaskResource(taskId, 'files', taskFilesResponseSchema);
}

export async function loadTaskSettings(taskId: number) {
  return readTaskResource(taskId, 'settings', taskSettingsResponseSchema);
}
