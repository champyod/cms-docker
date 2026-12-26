import {
  containerDependenciesResponseSchema,
  deploymentModeResponseSchema,
  maintenanceActionResponseSchema,
  rebuildImagesRequestSchema,
  restartAnalysisResponseSchema,
  serviceRestartRequestSchema,
  serviceRestartResponseSchema,
  updateServerResponseSchema,
  type DeploymentModeSetting,
  type MaintenanceActionResult,
  type RestartServicesResult,
  type UpdateServerResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function getDeploymentMode(): Promise<DeploymentModeSetting> {
  const outcome = await callApi('/api/deploy/mode', { schema: deploymentModeResponseSchema });
  if (!outcome.ok) throw new Error(outcome.error);
  return { mode: outcome.value.mode, resolved: outcome.value.resolved };
}

export async function analyzeRestartRequirements(
  changedKeys: readonly string[],
): Promise<{ requiredRestarts: string[] }> {
  const outcome = await callApi('/api/services/restart-requirements', {
    schema: restartAnalysisResponseSchema,
    query: { keys: changedKeys.join(',') },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return { requiredRestarts: outcome.value.requiredRestarts };
}

export async function analyzeContainerDependencies(
  containerNames: readonly string[],
): Promise<string[]> {
  const outcome = await callApi('/api/services/dependencies', {
    schema: containerDependenciesResponseSchema,
    query: { containers: containerNames.join(',') },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.containers;
}

export async function restartServices(
  type: 'all' | 'core' | 'admin' | 'worker' | 'custom',
  customList: string[] | undefined,
  reason: string,
): Promise<RestartServicesResult> {
  const parsed = serviceRestartRequestSchema.safeParse(
    customList === undefined ? { type, reason } : { type, customList, reason },
  );
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/services/restart', {
    method: 'POST',
    body: parsed.data,
    schema: serviceRestartResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message, output: outcome.value.output }
    : { success: false, error: outcome.error };
}

export async function updateServer(): Promise<UpdateServerResult> {
  const outcome = await callApi('/api/services/update-server', {
    method: 'POST',
    schema: updateServerResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message }
    : { success: false, error: outcome.error };
}

export async function pullLatestImages(): Promise<MaintenanceActionResult> {
  const outcome = await callApi('/api/docker/images/pull', {
    method: 'POST',
    schema: maintenanceActionResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message, output: outcome.value.output }
    : { success: false, error: outcome.error };
}

export async function rebuildImages(
  stack: 'core' | 'admin' | 'worker' | 'all',
): Promise<MaintenanceActionResult> {
  const parsed = rebuildImagesRequestSchema.safeParse({ stack });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/docker/images/rebuild', {
    method: 'POST',
    body: parsed.data,
    schema: maintenanceActionResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message, output: outcome.value.output }
    : { success: false, error: outcome.error };
}
