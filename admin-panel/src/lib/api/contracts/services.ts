import { z } from 'zod';

export const serviceStatusSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  running: z.number().int(),
  total: z.number().int(),
});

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
