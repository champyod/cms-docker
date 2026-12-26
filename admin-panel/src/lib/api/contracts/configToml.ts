import { z } from 'zod';

export const configTomlKeySchema = z.object({
  section: z.string(),
  key: z.string(),
});

export const configTomlUpdateSchema = z.object({
  section: z.string(),
  key: z.string(),
  value: z.string(),
});

export const configTomlValuesResponseSchema = z.object({
  success: z.literal(true),
  values: z.record(z.string(), z.string()),
});

export const configTomlUpdateResponseSchema = z.object({
  success: z.literal(true),
});

export const databaseProfilesResponseSchema = z.object({
  success: z.literal(true),
  profiles: z.array(z.string()),
});

export const activeContestIdResponseSchema = z.object({
  success: z.literal(true),
  contestId: z.number().int().nullable(),
});

export type ConfigValuesResult =
  | { success: true; values: Record<string, string> }
  | { success: false; error: string };

export type ConfigUpdateResult =
  | { success: true }
  | { success: false; error: string };

export type DatabaseProfilesResult =
  | { success: true; profiles: string[] }
  | { success: false; error: string };

export type ActiveContestIdResult =
  | { success: true; contestId: number | null }
  | { success: false; error: string };
