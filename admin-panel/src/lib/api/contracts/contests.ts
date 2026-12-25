import { z } from 'zod';

export const contestListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  is_active: z.boolean(),
  start: z.string(),
  stop: z.string(),
  timezone: z.string().nullable(),
  _count: z
    .object({
      contest_tasks: z.number().int(),
      participations: z.number().int(),
    })
    .optional(),
});

export type ContestListRow = z.infer<typeof contestListRowSchema>;

export const contestListResponseSchema = z.object({
  success: z.literal(true),
  contests: z.array(contestListRowSchema),
  totalPages: z.number().int(),
  total: z.number().int().optional(),
});

export const contestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  search: z.string().default(''),
  sort: z.string().optional(),
  dir: z.enum(['asc', 'desc']).optional(),
});
