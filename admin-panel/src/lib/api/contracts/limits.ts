import { z } from 'zod';

export const limitTargetsResponseSchema = z.object({
  success: z.literal(true),
  targets: z.array(z.object({ id: z.number().int(), label: z.string() })),
});

export type LimitTargetOption = z.infer<typeof limitTargetsResponseSchema>['targets'][number];
