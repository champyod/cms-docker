import {
  auditDetailResponseSchema,
  auditEntitiesResponseSchema,
  auditExportFiltersSchema,
  auditExportResponseSchema,
  type AuditDetailResult,
  type AuditExportFilters,
  type AuditExportResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function getAuditEntry(id: number): Promise<AuditDetailResult> {
  const outcome = await callApi(`/api/audit/${id}`, { schema: auditDetailResponseSchema });
  return outcome.ok
    ? { success: true, data: outcome.value.data }
    : { success: false, error: outcome.error };
}

export async function getDistinctEntities(): Promise<
  { success: true; data: string[] } | { success: false; error: string }
> {
  const outcome = await callApi('/api/audit/entities', { schema: auditEntitiesResponseSchema });
  return outcome.ok
    ? { success: true, data: outcome.value.data }
    : { success: false, error: outcome.error };
}

export async function exportAuditLog(filters: AuditExportFilters): Promise<AuditExportResult> {
  const parsed = auditExportFiltersSchema.safeParse(filters);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/audit/export', {
    method: 'POST',
    body: parsed.data,
    schema: auditExportResponseSchema,
  });
  return outcome.ok
    ? { success: true, csv: outcome.value.csv, rowCount: outcome.value.rowCount }
    : { success: false, error: outcome.error };
}
