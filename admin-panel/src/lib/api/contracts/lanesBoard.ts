import { z } from 'zod';

import { laneRecordSchema, laneRuleSchema, laneScopeSchema, laneWorkerSchema } from './backbone';
import { serviceRecordSchema } from './wiring';

export const queuedSubmissionSchema = z.object({
  submissionId: z.number().int(),
  username: z.string(),
  taskName: z.string(),
  contestId: z.number().int(),
  submittedAt: z.string(),
  laneId: z.number().int().nullable(),
});

export type QueuedSubmission = z.infer<typeof queuedSubmissionSchema>;

export const lanesBoardSchema = z.object({
  lanes: z.array(laneRecordSchema),
  laneWorkers: z.array(laneWorkerSchema),
  laneRules: z.array(laneRuleSchema),
  workerServices: z.array(serviceRecordSchema),
  queue: z.array(queuedSubmissionSchema),
});

export type LanesBoardData = z.infer<typeof lanesBoardSchema>;

export const lanesBoardResponseSchema = z.object({
  success: z.literal(true),
  board: lanesBoardSchema,
});

export const laneRuleCreateRequestSchema = z.object({
  scope: laneScopeSchema,
  submission_id: z.number().int().nullable().optional(),
  user_id: z.number().int().nullable().optional(),
  team_id: z.number().int().nullable().optional(),
  task_id: z.number().int().nullable().optional(),
  contest_id: z.number().int().nullable().optional(),
  priority: z.number().int().optional(),
  enabled: z.boolean().optional(),
});

export type LaneRuleCreateRequest = z.infer<typeof laneRuleCreateRequestSchema>;

export const laneRuleCreateResponseSchema = z.object({
  success: z.literal(true),
  rule: laneRuleSchema,
});

export const laneUpdateRequestSchema = z.object({
  name: z.string().optional(),
  default_for_contest_id: z.number().int().nullable().optional(),
  spillover_lane_id: z.number().int().nullable().optional(),
  max_concurrency: z.number().int().nullable().optional(),
  enabled: z.boolean().optional(),
});

export type LaneUpdateRequest = z.infer<typeof laneUpdateRequestSchema>;

export const laneUpdateResponseSchema = z.object({
  success: z.literal(true),
  lane: laneRecordSchema,
});

export const laneWorkerRequestSchema = z.object({
  workerServiceId: z.number().int(),
  assigned: z.boolean(),
});

export const laneAssignmentRequestSchema = z.object({
  laneId: z.number().int().nullable(),
});

export const lanesWriteResponseSchema = z.object({
  success: z.literal(true),
});
