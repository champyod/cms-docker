import { z } from 'zod';

import { exposureRecordSchema, serviceRecordSchema, wiringRecordSchema } from './wiring';

export const laneScopeSchema = z.enum([
  'submission',
  'user_contest',
  'team_contest',
  'task',
  'contest',
  'default',
]);

export type LaneScope = z.infer<typeof laneScopeSchema>;

export const laneRecordSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  default_for_contest_id: z.number().int().nullable(),
  spillover_lane_id: z.number().int().nullable(),
  max_concurrency: z.number().int().nullable(),
  enabled: z.boolean(),
});

export type LaneRecord = z.infer<typeof laneRecordSchema>;

export const laneWorkerSchema = z.object({
  lane_id: z.number().int(),
  worker_service_id: z.number().int(),
});

export type LaneWorker = z.infer<typeof laneWorkerSchema>;

export const laneRuleSchema = z.object({
  id: z.number().int(),
  lane_id: z.number().int(),
  scope: laneScopeSchema,
  submission_id: z.number().int().nullable(),
  user_id: z.number().int().nullable(),
  team_id: z.number().int().nullable(),
  task_id: z.number().int().nullable(),
  contest_id: z.number().int().nullable(),
  priority: z.number().int(),
  enabled: z.boolean(),
});

export type LaneRule = z.infer<typeof laneRuleSchema>;

export const nodePositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export type NodePosition = z.infer<typeof nodePositionSchema>;

export const backboneGraphSchema = z.object({
  services: z.array(serviceRecordSchema),
  wirings: z.array(wiringRecordSchema),
  exposures: z.array(exposureRecordSchema),
  lanes: z.array(laneRecordSchema),
  laneWorkers: z.array(laneWorkerSchema),
  laneRules: z.array(laneRuleSchema),
  positions: z.record(z.string(), nodePositionSchema),
});

export type BackboneGraph = z.infer<typeof backboneGraphSchema>;

export const backboneResponseSchema = z.object({
  success: z.literal(true),
  graph: backboneGraphSchema,
});

export const dryRunRequestSchema = z.object({
  graph: backboneGraphSchema,
});

export const dryRunCollisionSchema = z.object({
  kind: z.string(),
  message: z.string(),
});

export type DryRunCollision = z.infer<typeof dryRunCollisionSchema>;

export const dryRunChangeSchema = z.object({
  area: z.enum(['service', 'wiring', 'exposure', 'lane', 'lane_worker', 'lane_rule', 'position']),
  kind: z.enum(['add', 'remove', 'update']),
  key: z.string(),
  summary: z.string(),
});

export type DryRunChange = z.infer<typeof dryRunChangeSchema>;

export const nginxRouteDiffSchema = z.object({
  path: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});

export type NginxRouteDiff = z.infer<typeof nginxRouteDiffSchema>;

export const dryRunResultSchema = z.object({
  ok: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  collisions: z.array(dryRunCollisionSchema),
  changes: z.array(dryRunChangeSchema),
  nginx: z.array(nginxRouteDiffSchema),
});

export type DryRunResult = z.infer<typeof dryRunResultSchema>;

export const dryRunResponseSchema = z.object({
  success: z.literal(true),
  result: dryRunResultSchema,
});

export const backboneApplyResponseSchema = z.object({
  success: z.literal(true),
  graph: backboneGraphSchema,
});

export type BackboneDryRunOutcome =
  | { success: true; result: DryRunResult }
  | { success: false; error: string };

export type BackboneApplyOutcome =
  | { success: true; graph: BackboneGraph }
  | { success: false; error: string; code?: string };
