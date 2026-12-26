import { z } from 'zod';

export const discordSettingsResponseSchema = z.object({
  success: z.literal(true),
  configTomlPresent: z.boolean(),
  configWebhookUrl: z.string(),
});

export const discordSettingsSaveRequestSchema = z.object({
  webhookUrl: z.string(),
  roleId: z.string(),
  locale: z.string(),
});

export const discordSettingsSaveResponseSchema = z.object({
  success: z.literal(true),
});

export const discordTestRequestSchema = z.object({
  webhookUrl: z.string().optional(),
  roleId: z.string().optional(),
  locale: z.string(),
});

export const discordTestResponseSchema = z.object({
  success: z.literal(true),
  status: z.number().int(),
});

export interface DiscordSettingsInput {
  webhookUrl: string;
  roleId: string;
}

export type DiscordSettingsResult =
  | { success: true; configTomlPresent: boolean; configWebhookUrl: string }
  | { success: false; error: string };

export type DiscordSettingsSaveResult =
  | { success: true }
  | { success: false; error: string };

export type DiscordTestResult =
  | { success: true; status: number }
  | { success: false; error: string; status: number };
