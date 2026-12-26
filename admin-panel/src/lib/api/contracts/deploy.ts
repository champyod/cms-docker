import { z } from 'zod';

export const deployContestRequestSchema = z.object({
  contestId: z.number().int(),
});

export const deployContestResponseSchema = z.object({
  success: z.literal(true),
  operationId: z.string().optional(),
  error: z.string().optional(),
  alreadyRunning: z.boolean().optional(),
});

export interface DeployContestResult {
  success: boolean;
  operationId?: string;
  error?: string;
  alreadyRunning?: boolean;
}

export const activeDeployOperationSchema = z.object({
  operationId: z.string(),
  contestId: z.number().int(),
  startedAt: z.string(),
  percent: z.number().nullable(),
});

export type ActiveDeployOperation = z.infer<typeof activeDeployOperationSchema>;

export const activeDeployOperationResponseSchema = z.object({
  success: z.literal(true),
  operation: activeDeployOperationSchema.nullable(),
});

export const deploySettleResponseSchema = z.object({
  success: z.literal(true),
});
