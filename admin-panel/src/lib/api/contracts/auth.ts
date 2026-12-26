import { z } from 'zod';

export const captchaProviderSchema = z.enum(['turnstile', 'hcaptcha', 'recaptcha']);

export type CaptchaProvider = z.infer<typeof captchaProviderSchema>;

export const captchaStateSchema = z.object({
  success: z.literal(true),
  required: z.boolean(),
  enabled: z.boolean(),
  provider: captchaProviderSchema,
  siteKey: z.string(),
  threshold: z.number(),
  banThreshold: z.number(),
});

export type CaptchaState = z.infer<typeof captchaStateSchema>;

export const sessionAdminSchema = z.object({
  id: z.number().int(),
  username: z.string(),
});

export const sessionResponseSchema = z.object({
  success: z.literal(true),
  admin: sessionAdminSchema,
  permissions: z.array(z.string()),
});

export type SessionBootstrap = z.infer<typeof sessionResponseSchema>;

export const loginRequestSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  captchaToken: z.string().optional(),
  captchaProvider: captchaProviderSchema.optional(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const loginResponseSchema = z.object({
  success: z.literal(true),
  admin: sessionAdminSchema,
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const loginFailureSchema = z.object({
  success: z.literal(false),
  error: z.string(),
  captchaRequired: z.boolean().optional(),
  captchaProvider: captchaProviderSchema.optional(),
  captchaSiteKey: z.string().optional(),
});

export type LoginFailure = z.infer<typeof loginFailureSchema>;

export const logoutResponseSchema = z.object({
  success: z.literal(true),
});
