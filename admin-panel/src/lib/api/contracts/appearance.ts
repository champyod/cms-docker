import { z } from 'zod';

export const appearanceConfigResponseSchema = z.object({
  success: z.literal(true),
  content: z.string(),
  values: z.record(z.string(), z.string()),
});

export type AppearanceConfigResult =
  | { success: true; content: string; values: Record<string, string> }
  | { success: false; error: string };
