import {
  adminAccessResponseSchema,
  adminAccessSummaryResponseSchema,
  adminIdResponseSchema,
  adminOverrideResponseSchema,
  adminRevealResponseSchema,
  adminWriteResponseSchema,
  createAdminRequestSchema,
  setAdminGroupsRequestSchema,
  setAdminOverrideRequestSchema,
  updateAdminRequestSchema,
  type AdminAccess,
  type AdminAccessSummary,
  type CreateAdminRequest,
  type UpdateAdminRequest,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointResult, type EndpointSimpleResult } from '@/lib/api/endpoint';
import type { OverrideEffect } from '@/lib/permission-engine';

const ADMIN_BASE = '/api/admins';

export async function createAdmin(data: CreateAdminRequest): Promise<EndpointResult<{ adminId: number }>> {
  const parsed = createAdminRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(ADMIN_BASE, { method: 'POST', body: parsed.data, schema: adminIdResponseSchema });
  if (!outcome.ok) return { success: false, error: outcome.error };
  return { success: true, data: { adminId: outcome.value.adminId } };
}

export async function updateAdmin(adminId: number, data: UpdateAdminRequest): Promise<EndpointSimpleResult> {
  const parsed = updateAdminRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}`, {
    method: 'PUT',
    body: parsed.data,
    schema: adminWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function deleteAdmin(adminId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}`, {
    method: 'DELETE',
    schema: adminWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function revealAdminPassword(
  adminId: number,
): Promise<{ success: true; kind: 'bcrypt' } | { success: false; error: string }> {
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}/password-reveal`, {
    method: 'POST',
    schema: adminRevealResponseSchema,
  });
  return outcome.ok ? { success: true, kind: outcome.value.kind } : { success: false, error: outcome.error };
}

export async function getAdminAccess(adminId: number): Promise<EndpointResult<AdminAccess>> {
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}/access`, {
    schema: adminAccessResponseSchema,
  });
  return outcome.ok ? { success: true, data: outcome.value.access } : { success: false, error: outcome.error };
}

export async function listAdminsAccessSummary(): Promise<EndpointResult<AdminAccessSummary[]>> {
  const outcome = await callApi(`${ADMIN_BASE}/access-summary`, {
    schema: adminAccessSummaryResponseSchema,
  });
  return outcome.ok ? { success: true, data: outcome.value.summaries } : { success: false, error: outcome.error };
}

export async function setAdminGroups(
  adminId: number,
  groupIds: number[],
  reason: string,
): Promise<EndpointResult<{ adminId: number }>> {
  const parsed = setAdminGroupsRequestSchema.safeParse({ groupIds, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}/groups`, {
    method: 'PUT',
    body: parsed.data,
    schema: adminIdResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: { adminId: outcome.value.adminId } }
    : { success: false, error: outcome.error };
}

export async function setAdminOverride(
  adminId: number,
  permissionKey: string,
  effect: OverrideEffect,
  reason: string,
): Promise<EndpointResult<{ adminId: number; permissionKey: string }>> {
  const parsed = setAdminOverrideRequestSchema.safeParse({ permissionKey, effect, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}/overrides`, {
    method: 'PUT',
    body: parsed.data,
    schema: adminOverrideResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: { adminId: outcome.value.adminId, permissionKey: outcome.value.permissionKey } }
    : { success: false, error: outcome.error };
}

export async function clearAdminOverride(
  adminId: number,
  permissionKey: string,
): Promise<EndpointResult<{ adminId: number; permissionKey: string }>> {
  const outcome = await callApi(`${ADMIN_BASE}/${adminId}/overrides`, {
    method: 'DELETE',
    query: { permissionKey },
    schema: adminOverrideResponseSchema,
  });
  return outcome.ok
    ? { success: true, data: { adminId: outcome.value.adminId, permissionKey: outcome.value.permissionKey } }
    : { success: false, error: outcome.error };
}
