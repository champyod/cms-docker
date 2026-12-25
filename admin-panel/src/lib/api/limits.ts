import { limitTargetsResponseSchema, type LimitTargetOption } from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

export async function listLimitTargets(kind: 'contest' | 'task'): Promise<LimitTargetOption[]> {
  const outcome = await callApi('/api/limit-targets', {
    schema: limitTargetsResponseSchema,
    query: { kind },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.targets;
}
