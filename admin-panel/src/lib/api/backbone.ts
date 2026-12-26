import {
  backboneApplyResponseSchema,
  dryRunRequestSchema,
  dryRunResponseSchema,
  type BackboneApplyOutcome,
  type BackboneDryRunOutcome,
  type BackboneGraph,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function dryRunBackbone(graph: BackboneGraph): Promise<BackboneDryRunOutcome> {
  const parsed = dryRunRequestSchema.safeParse({ graph });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/backbone/dry-run', {
    method: 'POST',
    body: parsed.data,
    schema: dryRunResponseSchema,
  });
  return outcome.ok
    ? { success: true, result: outcome.value.result }
    : { success: false, error: outcome.error };
}

export async function applyBackbone(graph: BackboneGraph): Promise<BackboneApplyOutcome> {
  const parsed = dryRunRequestSchema.safeParse({ graph });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/backbone/apply', {
    method: 'POST',
    body: parsed.data,
    schema: backboneApplyResponseSchema,
  });
  return outcome.ok
    ? { success: true, graph: outcome.value.graph }
    : { success: false, error: outcome.error };
}
