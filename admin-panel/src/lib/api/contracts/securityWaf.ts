import { z } from 'zod';

export const wafRuleEngineSchema = z.enum(['On', 'DetectionOnly']);
export const wafResponseBodyAccessSchema = z.enum(['Off', 'On', 'Force', 'Rejected']);

export const wafSettingsSchema = z.object({
  enabled: z.boolean(),
  ruleEngine: wafRuleEngineSchema,
  responseBodyAccess: wafResponseBodyAccessSchema,
  paranoia: z.number().int(),
  anomalyInbound: z.number().int(),
  anomalyOutbound: z.number().int(),
});

export type WafSettings = z.infer<typeof wafSettingsSchema>;

export const wafCrsSettingsSchema = z.object({
  paranoia: z.number().int(),
  anomalyInbound: z.number().int(),
  anomalyOutbound: z.number().int(),
});

export type WafCrsSettings = z.infer<typeof wafCrsSettingsSchema>;

export const wafAlertSchema = z.object({
  id: z.string(),
  timestamp: z.string().nullable(),
  clientIp: z.string().nullable(),
  uri: z.string().nullable(),
  ruleIds: z.array(z.string()),
  anomalyScore: z.number().nullable(),
  blocked: z.boolean(),
  messages: z.array(z.string()),
});

export type WafAlert = z.infer<typeof wafAlertSchema>;

export const wafStateSchema = z.object({
  settings: wafSettingsSchema,
  crs: wafCrsSettingsSchema.nullable(),
  containerStatus: z.string().nullable(),
  alerts: z.array(wafAlertSchema),
  skippedAlertLines: z.number().int(),
});

export type WafState = z.infer<typeof wafStateSchema>;

export const wafStateResponseSchema = wafStateSchema.extend({
  success: z.literal(true),
});

export const wafSettingsInputSchema = z.object({
  enabled: z.string(),
  ruleEngine: z.string(),
  responseBodyAccess: z.string(),
  paranoia: z.string(),
  anomalyInbound: z.string(),
  anomalyOutbound: z.string(),
});

export type WafSettingsInput = z.infer<typeof wafSettingsInputSchema>;

export const wafSaveRequestSchema = z.object({
  settings: wafSettingsInputSchema,
  reason: z.string(),
});

export const wafReasonRequestSchema = z.object({
  reason: z.string(),
});

export const wafActionResponseSchema = z.object({
  success: z.literal(true),
  output: z.string().optional(),
});

export interface WafActionResult {
  success: boolean;
  error?: string;
  output?: string;
}
