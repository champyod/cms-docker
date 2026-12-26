import {
  discordSettingsResponseSchema,
  discordSettingsSaveRequestSchema,
  discordSettingsSaveResponseSchema,
  discordTestRequestSchema,
  discordTestResponseSchema,
  type DiscordSettingsInput,
  type DiscordSettingsResult,
  type DiscordSettingsSaveResult,
  type DiscordTestResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

function statusFromPayload(payload: unknown): number {
  if (typeof payload !== 'object' || payload === null) return 0;
  const status = (payload as { status?: unknown }).status;
  return typeof status === 'number' && Number.isInteger(status) ? status : 0;
}

export async function getDiscordNotificationSettings(): Promise<DiscordSettingsResult> {
  const outcome = await callApi('/api/notifications/settings', {
    schema: discordSettingsResponseSchema,
  });
  return outcome.ok
    ? {
        success: true,
        configTomlPresent: outcome.value.configTomlPresent,
        configWebhookUrl: outcome.value.configWebhookUrl,
      }
    : { success: false, error: outcome.error };
}

export async function saveDiscordNotificationSettings(
  input: DiscordSettingsInput,
  locale: string,
): Promise<DiscordSettingsSaveResult> {
  const parsed = discordSettingsSaveRequestSchema.safeParse({
    webhookUrl: input.webhookUrl,
    roleId: input.roleId,
    locale,
  });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/notifications/settings', {
    method: 'PUT',
    body: parsed.data,
    schema: discordSettingsSaveResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function sendTestDiscordAlert(
  input: Partial<DiscordSettingsInput> | undefined,
  locale: string,
): Promise<DiscordTestResult> {
  const parsed = discordTestRequestSchema.safeParse({
    ...(input?.webhookUrl === undefined ? {} : { webhookUrl: input.webhookUrl }),
    ...(input?.roleId === undefined ? {} : { roleId: input.roleId }),
    locale,
  });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error), status: 0 };
  const outcome = await callApi('/api/notifications/test', {
    method: 'POST',
    body: parsed.data,
    schema: discordTestResponseSchema,
  });
  return outcome.ok
    ? { success: true, status: outcome.value.status }
    : { success: false, error: outcome.error, status: statusFromPayload(outcome.payload) };
}
