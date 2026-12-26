import { z } from 'zod';

export const groupListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  is_seeded: z.boolean(),
  permissionCount: z.number().int(),
});

export type GroupListRow = z.infer<typeof groupListRowSchema>;

export const groupWithPermissionsSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  is_seeded: z.boolean(),
  permissionKeys: z.array(z.string()),
});

export type GroupWithPermissions = z.infer<typeof groupWithPermissionsSchema>;

export const groupListResponseSchema = z.object({
  success: z.literal(true),
  groups: z.array(groupListRowSchema),
});

export const groupsWithPermissionsResponseSchema = z.object({
  success: z.literal(true),
  groups: z.array(groupWithPermissionsSchema),
});

export const groupWriteRequestSchema = z.object({
  name: z.string().min(1, 'A group name is required'),
  description: z.string(),
  permissionKeys: z.array(z.string()),
  reason: z.string(),
});

export type GroupWriteRequest = z.infer<typeof groupWriteRequestSchema>;

export const groupWriteResponseSchema = z.object({
  success: z.literal(true),
  id: z.number().int(),
});

export const groupDeleteRequestSchema = z.object({
  reason: z.string(),
});
