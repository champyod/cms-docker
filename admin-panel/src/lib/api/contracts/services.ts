import { z } from 'zod';

export const serviceStatusRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  status: z.enum(['ok', 'degraded', 'down', 'unknown']),
  latencyMs: z.number().nullable(),
  peakMs: z.number().nullable().optional(),
  p50Ms: z.number().nullable(),
  p95Ms: z.number().nullable(),
  check: z.string(),
  error: z.string().nullable(),
  updatedAt: z.string(),
});

export const serviceStatusSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  running: z.number().int(),
  total: z.number().int(),
  services: z.array(serviceStatusRowSchema).default([]),
});

export type ServiceStatusRow = z.infer<typeof serviceStatusRowSchema>;

export type ServiceStatus = z.infer<typeof serviceStatusSchema>;

export const serviceStatusResponseSchema = serviceStatusSchema.extend({
  success: z.literal(true),
});

export const deploymentModeSchema = z.enum(['img', 'src']);

export const deploymentModeSettingSchema = z.object({
  mode: deploymentModeSchema,
  resolved: z.boolean(),
});

export type DeploymentModeSetting = z.infer<typeof deploymentModeSettingSchema>;

export const deploymentModeResponseSchema = deploymentModeSettingSchema.extend({
  success: z.literal(true),
});

export const restartAnalysisResponseSchema = z.object({
  success: z.literal(true),
  requiredRestarts: z.array(z.string()),
});

export const serviceRestartRequestSchema = z.object({
  type: z.enum(['all', 'core', 'admin', 'worker', 'custom']),
  customList: z.array(z.string()).optional(),
  reason: z.string(),
});

export const serviceRestartResponseSchema = z.object({
  success: z.literal(true),
  message: z.string(),
  output: z.string().optional(),
});

export type RestartServicesResult =
  | { readonly success: true; readonly message: string; readonly output?: string }
  | { readonly success: false; readonly error: string };

export const updateServerResponseSchema = z.object({
  success: z.literal(true),
  message: z.string(),
});

export type UpdateServerResult =
  | { success: true; message: string }
  | { success: false; error: string };

export const containerDependenciesResponseSchema = z.object({
  success: z.literal(true),
  containers: z.array(z.string()),
});

export const rebuildImagesRequestSchema = z.object({
  stack: z.enum(['core', 'admin', 'worker', 'all']),
});

export const maintenanceActionResponseSchema = z.object({
  success: z.literal(true),
  message: z.string(),
  output: z.string(),
});

export type MaintenanceActionResult =
  | { success: true; message: string; output: string }
  | { success: false; error: string; output?: string };
