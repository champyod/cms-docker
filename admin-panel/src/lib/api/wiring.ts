import {
  exposureApplyResponseSchema,
  exposureInputSchema,
  previewResponseSchema,
  serviceInputSchema,
  wiringInputSchema,
  writeResponseSchema,
  type ExposureApplyResult,
  type ExposureInput,
  type PreviewResult,
  type ServiceInput,
  type WiringInput,
  type WriteResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

function writeResult(outcome: { ok: boolean; error?: string }): WriteResult {
  return outcome.ok
    ? { success: true }
    : { success: false, error: outcome.error ?? 'The request was refused' };
}

export async function saveServiceAction(input: ServiceInput): Promise<WriteResult> {
  const parsed = serviceInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/services/wiring/services', {
    method: 'POST',
    body: parsed.data,
    schema: writeResponseSchema,
  });
  return writeResult(outcome);
}

export async function removeServiceAction(id: number): Promise<WriteResult> {
  const outcome = await callApi(`/api/services/wiring/services/${id}`, {
    method: 'DELETE',
    schema: writeResponseSchema,
  });
  return writeResult(outcome);
}

export async function saveWiringAction(input: WiringInput): Promise<WriteResult> {
  const parsed = wiringInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/services/wiring/wirings', {
    method: 'POST',
    body: parsed.data,
    schema: writeResponseSchema,
  });
  return writeResult(outcome);
}

export async function removeWiringAction(id: number): Promise<WriteResult> {
  const outcome = await callApi(`/api/services/wiring/wirings/${id}`, {
    method: 'DELETE',
    schema: writeResponseSchema,
  });
  return writeResult(outcome);
}

export async function removeExposureAction(id: number): Promise<WriteResult> {
  const outcome = await callApi(`/api/services/wiring/exposures/${id}`, {
    method: 'DELETE',
    schema: writeResponseSchema,
  });
  return writeResult(outcome);
}

export async function saveExposureApplyAction(
  input: ExposureInput,
): Promise<ExposureApplyResult> {
  const parsed = exposureInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      outcome: 'refused-validation',
      error: firstIssueMessage(parsed.error),
    };
  }
  const outcome = await callApi('/api/services/wiring/exposures/apply', {
    method: 'POST',
    body: parsed.data,
    schema: exposureApplyResponseSchema,
  });
  return outcome.ok
    ? outcome.value.result
    : { success: false, outcome: 'refused', error: outcome.error };
}

export async function previewRegistryAction(): Promise<PreviewResult> {
  const outcome = await callApi('/api/services/wiring/preview', {
    method: 'POST',
    schema: previewResponseSchema,
  });
  return outcome.ok
    ? { success: true, artifacts: outcome.value.artifacts }
    : { success: false, error: outcome.error };
}

export type { ExposureApplyResult, PreviewResult, WriteResult };
