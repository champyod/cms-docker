import { z } from 'zod';

export const serviceStatusSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  running: z.number().int(),
  total: z.number().int(),
});

export type ServiceStatus = z.infer<typeof serviceStatusSchema>;

export const serviceStatusResponseSchema = serviceStatusSchema.extend({
  success: z.literal(true),
});
