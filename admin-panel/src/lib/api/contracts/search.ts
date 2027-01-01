import { z } from 'zod';

export const searchResultSchema = z.object({
  users: z.array(
    z.object({
      id: z.number().int(),
      username: z.string(),
      first_name: z.string(),
      last_name: z.string(),
    }),
  ),
  tasks: z.array(z.object({ id: z.number().int(), name: z.string(), title: z.string() })),
  contests: z.array(
    z.object({ id: z.number().int(), name: z.string(), description: z.string() }),
  ),
  admins: z.array(
    z.object({ id: z.number().int(), username: z.string(), name: z.string() }),
  ),
  submissions: z
    .array(
      z.object({
        id: z.number().int(),
        task_name: z.string(),
        username: z.string(),
        verdict: z.string().nullable().optional(),
      }),
    )
    .default([]),
  truncated: z.boolean().default(false),
});

export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchResponseSchema = searchResultSchema.extend({
  success: z.literal(true),
});
