import { z } from 'zod';

export const blockKindSchema = z.enum(['waf', 'fail2ban', 'login_lockout', 'login_exemption']);
export const blockSourceSchema = z.enum(['app', 'agent']);

export const securityBlockSchema = z.object({
  id: z.string(),
  kind: blockKindSchema,
  source: blockSourceSchema,
  ip: z.string().nullable(),
  subject: z.string().nullable(),
  detail: z.unknown(),
  startedAt: z.string(),
  expiresAt: z.string().nullable(),
  active: z.boolean(),
});

export type SecurityBlock = z.infer<typeof securityBlockSchema>;

export const bannedAddressSchema = z.object({
  jail: z.string(),
  ip: z.string(),
  bannedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

export const bannedAddressViewSchema = z.object({
  bans: z.array(bannedAddressSchema),
  jailNames: z.array(z.string()),
  agentStateUpdatedAt: z.string().nullable(),
  agentReported: z.boolean(),
});

export type BannedAddressView = z.infer<typeof bannedAddressViewSchema>;

export const loginActivityRowSchema = z.object({
  key: z.string(),
  surface: z.string(),
  subject: z.string(),
  username: z.string().nullable(),
  ip: z.string(),
  failures: z.number().int(),
  windowSeconds: z.number().int(),
  lastFailedAt: z.string(),
  lastSuccessAt: z.string().nullable(),
});

export type LoginActivityRow = z.infer<typeof loginActivityRowSchema>;

export const loginActivityResultSchema = z.union([
  z.object({ ok: z.literal(true), rows: z.array(loginActivityRowSchema) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export type LoginActivityResult = z.infer<typeof loginActivityResultSchema>;

export const captchaStatusSchema = z.object({
  enabled: z.boolean(),
  threshold: z.number().int(),
  banThreshold: z.number().int(),
  counterStoreReachable: z.boolean(),
  providers: z.array(z.object({ provider: z.string(), healthy: z.boolean() })),
});

export type CaptchaStatus = z.infer<typeof captchaStatusSchema>;

export const securityBlocksResponseSchema = z.object({
  success: z.literal(true),
  banned: bannedAddressViewSchema.nullable(),
  lockouts: z.array(securityBlockSchema).nullable(),
  exemptions: z.array(securityBlockSchema).nullable(),
  activity: loginActivityResultSchema.nullable(),
  captcha: captchaStatusSchema.nullable(),
  labels: z.record(z.string(), z.string()),
});

export const securityBlocksPayloadSchema = securityBlocksResponseSchema.omit({ success: true });

export type SecurityBlocksPayload = z.infer<typeof securityBlocksPayloadSchema>;

export const securityActionResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export interface SecurityActionResult {
  success: boolean;
  error?: string;
  message?: string;
}

export const queueUnbanRequestSchema = z.object({
  jail: z.string(),
  ip: z.string(),
  reason: z.string(),
});

export const unlockLockoutRequestSchema = z.object({
  username: z.string(),
  ip: z.string(),
  reason: z.string(),
});

export const clearActivityRequestSchema = z.object({
  key: z.string(),
  reason: z.string(),
});

export const loginAttemptSchema = z.object({
  at: z.number(),
  ip: z.string(),
  surfaceKey: z.string(),
  path: z.string(),
  ua: z.string().nullable(),
});

export type LoginAttempt = z.infer<typeof loginAttemptSchema>;

export const counterAttemptsResponseSchema = z.object({
  success: z.literal(true),
  attempts: z.array(loginAttemptSchema),
});

export const exemptionScopeSchema = z.enum(['account_address', 'account', 'address']);

export type ExemptionScopeInput = z.infer<typeof exemptionScopeSchema>;

export const grantExemptionRequestSchema = z.object({
  scope: exemptionScopeSchema,
  username: z.string(),
  ip: z.string(),
  reason: z.string(),
});

export const revokeExemptionRequestSchema = z.object({
  subject: z.string(),
  ip: z.string(),
  reason: z.string(),
});
