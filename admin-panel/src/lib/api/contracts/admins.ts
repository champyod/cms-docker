import { z } from 'zod';

import { emptyToUndefined } from './shared';

export const overrideEffectSchema = z.enum(['allow', 'deny']);

export const adminRowSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  last_login_at: z.string().nullable(),
});

export type AdminRow = z.infer<typeof adminRowSchema>;

export const adminListResponseSchema = z.object({
  success: z.literal(true),
  admins: z.array(adminRowSchema),
});

export const adminAccessGroupSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});

export const adminAccessOverrideSchema = z.object({
  permissionKey: z.string(),
  effect: overrideEffectSchema,
  reason: z.string().nullable(),
});

export type AdminAccessOverride = z.infer<typeof adminAccessOverrideSchema>;

export const adminAccessSchema = z.object({
  groups: z.array(adminAccessGroupSchema),
  overrides: z.array(adminAccessOverrideSchema),
});

export type AdminAccess = z.infer<typeof adminAccessSchema>;

export const adminAccessResponseSchema = z.object({
  success: z.literal(true),
  access: adminAccessSchema,
});

export const adminAccessSummarySchema = z.object({
  adminId: z.number().int(),
  groupNames: z.array(z.string()),
  overrideCount: z.number().int(),
});

export type AdminAccessSummary = z.infer<typeof adminAccessSummarySchema>;

export const adminAccessSummaryResponseSchema = z.object({
  success: z.literal(true),
  summaries: z.array(adminAccessSummarySchema),
});

export const adminOverrideInputSchema = z.object({
  permissionKey: z.string().min(1),
  effect: overrideEffectSchema,
  reason: z.preprocess(emptyToUndefined, z.string().optional()),
});

export const createAdminRequestSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  groupIds: z.array(z.number().int()).optional(),
  overrides: z.array(adminOverrideInputSchema).optional(),
});

export type CreateAdminRequest = z.infer<typeof createAdminRequestSchema>;

export const updateAdminRequestSchema = z.object({
  name: z.preprocess(emptyToUndefined, z.string().optional()),
  enabled: z.boolean().optional(),
  password: z.preprocess(emptyToUndefined, z.string().optional()),
  groupIds: z.array(z.number().int()).optional(),
  overrides: z.array(adminOverrideInputSchema).optional(),
});

export type UpdateAdminRequest = z.infer<typeof updateAdminRequestSchema>;

export const adminWriteResponseSchema = z.object({
  success: z.literal(true),
});

export const adminIdResponseSchema = z.object({
  success: z.literal(true),
  adminId: z.number().int(),
});

export const adminOverrideResponseSchema = z.object({
  success: z.literal(true),
  adminId: z.number().int(),
  permissionKey: z.string(),
});

export const adminRevealResponseSchema = z.object({
  success: z.literal(true),
  kind: z.literal('bcrypt'),
});

export const setAdminGroupsRequestSchema = z.object({
  groupIds: z.array(z.number().int()),
  reason: z.string().min(1, 'A reason is required to change group membership'),
});

export const setAdminOverrideRequestSchema = z.object({
  permissionKey: z.string().min(1),
  effect: overrideEffectSchema,
  reason: z.string().min(1, 'A reason is required for a permission override'),
});
