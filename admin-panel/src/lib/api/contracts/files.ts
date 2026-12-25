import { z } from 'zod';

export const fileDigestResponseSchema = z.object({
  success: z.literal(true),
  data: z.string(),
});
