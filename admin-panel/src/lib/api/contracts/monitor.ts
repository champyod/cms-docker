import { z } from 'zod';

export const monitorTargetSchema = z.object({
  id: z.string(),
  url: z.string(),
  interval: z.number().int(),
  timeout: z.number().int(),
  expectedStatus: z.number().int(),
  alertDiscord: z.boolean(),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type MonitorTarget = z.infer<typeof monitorTargetSchema>;

export const addMonitorTargetRequestSchema = z.object({
  url: z.string(),
  interval: z.number().int().optional(),
  timeout: z.number().int().optional(),
  expectedStatus: z.number().int().optional(),
  alertDiscord: z.boolean().optional(),
});

export interface AddMonitorTargetInput {
  readonly url: string;
  readonly interval?: number;
  readonly timeout?: number;
  readonly expectedStatus?: number;
  readonly alertDiscord?: boolean;
}

export const monitorTargetsResponseSchema = z.object({
  success: z.literal(true),
  targets: z.array(monitorTargetSchema),
});

export const monitorTargetResponseSchema = z.object({
  success: z.literal(true),
  target: monitorTargetSchema,
});

export const monitorTargetRemoveResponseSchema = z.object({
  success: z.literal(true),
});

export const monitorTestResultSchema = z.object({
  status: z.number().int(),
  expectedStatus: z.number().int(),
  matched: z.boolean(),
  latency: z.number().int(),
});

export type MonitorTestResult = z.infer<typeof monitorTestResultSchema>;

export const monitorTestResponseSchema = z.object({
  success: z.literal(true),
  result: monitorTestResultSchema,
});

export interface MonitorTargetMutationResult {
  success: boolean;
  error?: string;
  data?: MonitorTarget;
}

export interface MonitorTargetRemoveResult {
  success: boolean;
  error?: string;
}

export interface MonitorTargetTestResult {
  success: boolean;
  error?: string;
  data?: MonitorTestResult;
}
