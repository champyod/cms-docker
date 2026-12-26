import {
  containerActionResponseSchema,
  containerComposeRequestSchema,
  containerComposeResponseSchema,
  containerConfigPutRequestSchema,
  containerConfigResponseSchema,
  containerConfigUpdateRequestSchema,
  containerContestIdResponseSchema,
  containerControlRequestSchema,
  containerIdRequestSchema,
  containerLogResponseSchema,
  type ContainerActionResult,
  type ContainerConfigUpdate,
  type ContainerContestIdResult,
  type ContainerLogResult,
  type ContainerRestartConfig,
  type RunComposeResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

const DEFAULT_LOG_TAIL = 100;

function actionResult(outcome: { ok: boolean; error?: string }): ContainerActionResult {
  return outcome.ok
    ? { success: true }
    : { success: false, error: outcome.error ?? 'The request was refused' };
}

export async function controlContainer(
  id: string,
  action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause',
): Promise<ContainerActionResult> {
  const parsed = containerControlRequestSchema.safeParse({ id, action });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/containers/control', {
    method: 'POST',
    body: parsed.data,
    schema: containerActionResponseSchema,
  });
  return actionResult(outcome);
}

export async function runCompose(
  action: 'up' | 'down' | 'restart' | 'build',
  serviceType?: 'core' | 'admin' | 'contest' | 'worker',
): Promise<RunComposeResult> {
  const parsed = containerComposeRequestSchema.safeParse(
    serviceType === undefined ? { action } : { action, serviceType },
  );
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/containers/compose', {
    method: 'POST',
    body: parsed.data,
    schema: containerComposeResponseSchema,
  });
  return outcome.ok
    ? { success: true, output: outcome.value.output }
    : { success: false, error: outcome.error };
}

export async function fetchContainerLogs(
  id: string,
  tail: number = DEFAULT_LOG_TAIL,
): Promise<ContainerLogResult> {
  const outcome = await callApi('/api/containers/logs', {
    schema: containerLogResponseSchema,
    query: { id, tail },
  });
  return outcome.ok
    ? { success: true, logs: outcome.value.logs }
    : { success: false, error: outcome.error };
}

export async function getContainerLogs(
  id: string,
  tail: number = DEFAULT_LOG_TAIL,
): Promise<ContainerLogResult> {
  const outcome = await callApi('/api/containers/logs/recorded', {
    schema: containerLogResponseSchema,
    query: { id, tail },
  });
  return outcome.ok
    ? { success: true, logs: outcome.value.logs }
    : { success: false, error: outcome.error };
}

export async function getContainerConfig(): Promise<ContainerRestartConfig> {
  const outcome = await callApi('/api/containers/config', {
    schema: containerConfigResponseSchema,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.config;
}

export async function updateContainerConfig(
  containerId: string,
  config: ContainerConfigUpdate,
): Promise<ContainerActionResult> {
  const parsedConfig = containerConfigUpdateRequestSchema.safeParse(config);
  if (!parsedConfig.success) return { success: false, error: firstIssueMessage(parsedConfig.error) };
  const parsed = containerConfigPutRequestSchema.safeParse({
    containerId,
    config: parsedConfig.data,
  });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/containers/config', {
    method: 'PUT',
    body: parsed.data,
    schema: containerActionResponseSchema,
  });
  return actionResult(outcome);
}

export async function resetRestartCount(containerId: string): Promise<ContainerActionResult> {
  const parsed = containerIdRequestSchema.safeParse({ containerId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/containers/config/reset-restarts', {
    method: 'POST',
    body: parsed.data,
    schema: containerActionResponseSchema,
  });
  return actionResult(outcome);
}

export async function syncContainerConfigWithDocker(
  containerId: string,
): Promise<ContainerActionResult> {
  const parsed = containerIdRequestSchema.safeParse({ containerId });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/containers/config/sync', {
    method: 'POST',
    body: parsed.data,
    schema: containerActionResponseSchema,
  });
  return actionResult(outcome);
}

export async function getContainerContestId(): Promise<ContainerContestIdResult> {
  const outcome = await callApi('/api/containers/contest-id', {
    schema: containerContestIdResponseSchema,
  });
  return outcome.ok
    ? { success: true, contestId: outcome.value.contestId }
    : { success: false, error: outcome.error };
}
