import { z } from 'zod';

export const workerConfigSchema = z.object({
  host: z.string(),
  port: z.number().int(),
});

export type WorkerConfig = z.infer<typeof workerConfigSchema>;

export const workersConfigResponseSchema = z.object({
  success: z.literal(true),
  workers: z.array(workerConfigSchema),
  error: z.string().nullable(),
});

export const workersConfigUpdateRequestSchema = z.object({
  workers: z.array(workerConfigSchema),
});

export const workersConfigUpdateResponseSchema = z.object({
  success: z.literal(true),
});

export const workerConnectionStateSchema = z.enum(['connected', 'busy', 'disconnected', 'unknown']);

export const workerNodeViewSchema = z.object({
  id: z.string(),
  host: z.string(),
  port: z.number().int(),
  shard: z.number().int().nullable(),
  endpoint: z.string(),
  connection: workerConnectionStateSchema,
  state: z.string(),
  health: z.string(),
  activity: z.string(),
  reachable: z.boolean(),
  tasks: z.number().int(),
  load: z.number(),
  lagging: z.boolean(),
  contest: z.number().int().nullable(),
  uptime: z.string(),
  restarts: z.number().int(),
  lastLog: z.string(),
});

export type WorkerNodeView = z.infer<typeof workerNodeViewSchema>;

export const workersLiveStatusResponseSchema = z.object({
  success: z.literal(true),
  forbidden: z.boolean(),
  canManage: z.boolean(),
  workers: z.array(workerNodeViewSchema),
  error: z.string().nullable(),
});

export interface WorkerConfigRead {
  workers: WorkerConfig[];
  error: string | null;
}

export interface WorkersLiveStatus {
  forbidden: boolean;
  canManage: boolean;
  workers: WorkerNodeView[];
  error: string | null;
}

export interface WorkerConfigUpdateResult {
  success: boolean;
  error?: string;
}
