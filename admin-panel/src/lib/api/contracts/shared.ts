import { z } from 'zod';

/**
 * Shared boundary contracts for the panel API.
 *
 * Why the coercion helpers live here: HTML inputs hand back '' for a field the operator left
 * blank, and a Rust handler reads '' as an invalid value rather than an absent one. Every schema
 * that accepts an optional form value must clear it in one place, or each form drifts into its
 * own idea of what empty means.
 */

export function emptyToUndefined(value: unknown): unknown {
  return value === '' ? undefined : value;
}

export function emptyToNull(value: unknown): unknown {
  return value === '' ? null : value;
}

export const optionalTrimmedString = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}, z.string().optional());

export const wholeNumber = z.preprocess((value) => {
  if (typeof value === 'string') return value.trim() === '' ? undefined : Number(value);
  return value;
}, z.number().int());

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Turns the date forms an HTML form produces into one ISO instant, and leaves a value it cannot
 * read for the schema to refuse instead of silently inventing a date.
 */
export function toIsoDateTime(value: unknown): unknown {
  if (value === '' || value === null || value === undefined) return undefined;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? value : value.toISOString();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
  }
  return value;
}

export const isoDateTime = z.preprocess(
  (value) => {
    const normalized = toIsoDateTime(value);
    return normalized;
  },
  z.string().regex(ISO_DATE_PATTERN, 'must be an ISO date'),
);

export const isoDateTimeOptional = z.preprocess(
  (value) => toIsoDateTime(value),
  z.string().regex(ISO_DATE_PATTERN, 'must be an ISO date').optional(),
);

export const apiFailureSchema = z.object({
  success: z.literal(false),
  error: z.string(),
  code: z.string().optional(),
  redirect: z.string().optional(),
  errors: z.record(z.string(), z.union([z.array(z.string()), z.string()])).optional(),
});

export type ApiFailure = z.infer<typeof apiFailureSchema>;

export const sessionExpiredSchema = z.object({
  code: z.literal('session_expired'),
  redirect: z.string().optional(),
});

export type SessionExpired = z.infer<typeof sessionExpiredSchema>;

/**
 * The list parameters every table shares. Page and size are coerced because URL query strings
 * arrive as text, and the bounds match what the panel's own page-size menus offer.
 */
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  search: optionalTrimmedString,
});

export type ListQuery = z.infer<typeof listQuerySchema>;

/**
 * One live frame as it travels on the wire. It mirrors `LiveEnvelope` in `lib/live/frames.ts`;
 * why it exists separately is that the wire side must refuse a malformed instant at the boundary,
 * while the in-process side is already typed and carries no runtime schema.
 */
export function liveEnvelopeSchema<T extends z.ZodType>(frame: T) {
  return z.object({
    readAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'must be an ISO instant'),
    frame,
    reads: z.record(z.string(), z.string()).optional(),
  });
}
