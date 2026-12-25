import { z } from 'zod';

export const laneBoardItemSchema = z.object({
  submissionId: z.number().int(),
  lane: z.string(),
  username: z.string(),
  taskName: z.string(),
  timestamp: z.string(),
  waitingCount: z.number().int(),
  assignedBy: z.number().int().nullable(),
  reason: z.string().nullable(),
});

export type LaneBoardItem = z.infer<typeof laneBoardItemSchema>;

export const laneBoardLaneSchema = z.object({
  lane: z.string(),
  items: z.array(laneBoardItemSchema),
});

export type LaneBoardLane = z.infer<typeof laneBoardLaneSchema>;

export const laneBoardSchema = z.object({
  lanes: z.array(laneBoardLaneSchema),
  waitingSource: z.enum(['rpc', 'database']),
});

export type LaneBoard = z.infer<typeof laneBoardSchema>;

export const laneBoardResponseSchema = laneBoardSchema.extend({
  success: z.literal(true),
});

export const laneActionRequestSchema = z.object({
  submissionId: z.number().int(),
  lane: z.string(),
  reason: z.string(),
});

export const laneWriteResponseSchema = z.object({
  success: z.literal(true),
});
