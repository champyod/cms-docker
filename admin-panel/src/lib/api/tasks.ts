import { taskSettingsResponseSchema } from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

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
