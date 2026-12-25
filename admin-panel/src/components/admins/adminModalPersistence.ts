import { clearAdminOverride, createAdmin, setAdminGroups, setAdminOverride, updateAdmin } from '@/lib/api/admins';
import type { AdminAccessOverride, AdminRow } from '@/lib/api/contracts';
import { stripDisallowedFields } from '@/lib/field-permissions';
import type { OverrideEffect } from '@/lib/permission-engine';
import type { AdminFormState } from './adminFormConfig';

export interface OverrideDraft {
  permissionKey: string;
  effect: OverrideEffect;
  reason: string;
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const lookup = new Set(b);
  return a.every((id) => lookup.has(id));
}

export interface AdminAccessDraft {
  selectedGroupIds: number[];
  originalGroupIds: number[];
  overrides: OverrideDraft[];
  originalOverrides: AdminAccessOverride[];
  accessReason: string;
}

export async function persistAdminAccessChanges(adminId: number, draft: AdminAccessDraft): Promise<string | null> {
  const groupChangePending = !sameIds(draft.selectedGroupIds, draft.originalGroupIds);
  const originalByKey = new Map(draft.originalOverrides.map((override) => [override.permissionKey, override]));
  const changedOverrides: OverrideDraft[] = [];
  for (const candidate of draft.overrides) {
    const original = originalByKey.get(candidate.permissionKey);
    if (!original || original.effect !== candidate.effect || (original.reason ?? '') !== candidate.reason) {
      changedOverrides.push(candidate);
    }
  }
  const removedOverrides = draft.originalOverrides.filter(
    (original) => !draft.overrides.some((candidate) => candidate.permissionKey === original.permissionKey),
  );

  if (!groupChangePending && changedOverrides.length === 0 && removedOverrides.length === 0) return null;
  if (!draft.accessReason.trim()) return 'A reason is required for access changes';
  for (const change of changedOverrides) {
    if (!change.reason.trim()) return `A reason is required for the override on "${change.permissionKey}"`;
  }

  if (groupChangePending) {
    const result = await setAdminGroups(adminId, draft.selectedGroupIds, draft.accessReason.trim());
    if (!result.success) return result.error;
  }
  for (const change of changedOverrides) {
    const result = await setAdminOverride(adminId, change.permissionKey, change.effect, change.reason.trim());
    if (!result.success) return result.error;
  }
  for (const removed of removedOverrides) {
    const result = await clearAdminOverride(adminId, removed.permissionKey);
    if (!result.success) return result.error;
  }
  return null;
}

export interface PersistAdminAccountParams {
  initialData: AdminRow | null | undefined;
  formData: AdminFormState;
  callerPermissionSet: ReadonlySet<string>;
}

export async function persistAdminAccount({
  initialData,
  formData,
  callerPermissionSet,
}: PersistAdminAccountParams): Promise<{ success: boolean; error?: string; adminId: number | null }> {
  if (initialData) {
    const allowed = stripDisallowedFields('admins', formData as unknown as Record<string, unknown>, callerPermissionSet);
    const updated = await updateAdmin(initialData.id, {
      name: allowed.name as string | undefined,
          ...(allowed.password ? { password: allowed.password as string } : {}),
    });
    if (!updated.success) return { success: false, error: updated.error, adminId: initialData.id };
    return { success: true, adminId: initialData.id };
  }

  const created = await createAdmin({
    name: formData.name,
    username: formData.username,
    password: formData.password,
  });
  if (!created.success) return { success: false, error: created.error, adminId: null };
  return { success: true, adminId: created.data.adminId };
}
