import { z } from 'zod';

export const containerInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string(),
  status: z.string(),
  state: z.string(),
  created: z.string(),
  isCmsContainer: z.boolean(),
  protected: z.boolean(),
});

export type ContainerInfo = z.infer<typeof containerInfoSchema>;

export const containerRestartConfigEntrySchema = z.object({
  autoRestart: z.boolean(),
  maxRestarts: z.number().int(),
  currentRestarts: z.number().int(),
  lastRestartTime: z.number().optional(),
  discordNotifications: z.boolean(),
});

export const containerRestartConfigSchema = z.record(z.string(), containerRestartConfigEntrySchema);

export type ContainerRestartConfig = z.infer<typeof containerRestartConfigSchema>;

export const containerActionSchema = z.enum(['start', 'stop', 'restart', 'pause', 'unpause']);
export const composeActionSchema = z.enum(['up', 'down', 'restart', 'build']);
export const composeServiceSchema = z.enum(['core', 'admin', 'contest', 'worker']);

export const containerControlRequestSchema = z.object({
  id: z.string(),
  action: containerActionSchema,
});

export const containerComposeRequestSchema = z.object({
  action: composeActionSchema,
  serviceType: composeServiceSchema.optional(),
});

export const containerConfigUpdateRequestSchema = z.object({
  autoRestart: z.boolean().optional(),
  maxRestarts: z.number().int().optional(),
  currentRestarts: z.number().int().optional(),
  discordNotifications: z.boolean().optional(),
});

export type ContainerConfigUpdate = z.infer<typeof containerConfigUpdateRequestSchema>;

export const containerConfigPutRequestSchema = z.object({
  containerId: z.string(),
  config: containerConfigUpdateRequestSchema,
});

export const containerIdRequestSchema = z.object({
  containerId: z.string(),
});

export const containerActionResponseSchema = z.object({
  success: z.literal(true),
});

export const containerComposeResponseSchema = z.object({
  success: z.literal(true),
  output: z.string(),
});

export const containerLogResponseSchema = z.object({
  success: z.literal(true),
  logs: z.string(),
});

export const containerConfigResponseSchema = z.object({
  success: z.literal(true),
  config: containerRestartConfigSchema,
});

export const containerContestIdResponseSchema = z.object({
  success: z.literal(true),
  contestId: z.number().int().nullable(),
});

export type ContainerLogResult =
  | { success: true; logs: string }
  | { success: false; error: string };

export type ContainerActionResult =
  | { success: true }
  | { success: false; error: string };

export type RunComposeResult =
  | { success: true; output: string }
  | { success: false; error: string };

export type ContainerContestIdResult =
  | { success: true; contestId: number | null }
  | { success: false; error: string };
