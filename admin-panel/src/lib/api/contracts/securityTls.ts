import { z } from 'zod';

export const certificateStatusSchema = z.object({
  lineage: z.string(),
  subject: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  daysRemaining: z.number().int(),
  expiresSoon: z.boolean(),
});

export type CertificateStatus = z.infer<typeof certificateStatusSchema>;

export const tlsStateSchema = z.object({
  lineages: z.array(certificateStatusSchema),
  unreadableLineages: z.array(z.string()),
  proxyStatus: z.string().nullable(),
  certbotStatus: z.string().nullable(),
});

export type TlsState = z.infer<typeof tlsStateSchema>;

export const tlsStateResponseSchema = tlsStateSchema.extend({
  success: z.literal(true),
});

export const tlsRenewRequestSchema = z.object({
  reason: z.string(),
});

export const tlsActionResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
});

export interface TlsActionResult {
  success: boolean;
  error?: string;
  message?: string;
}
