import {
  previewDeletionResponseSchema,
  previewSampleResponseSchema,
  previewStartRequestSchema,
  previewStartResponseSchema,
  previewTablesResponseSchema,
  promoteRequestSchema,
  promoteResponseSchema,
  promoteStatusResponseSchema,
  resolveConflictRequestSchema,
  resolveConflictResponseSchema,
  validateRequestSchema,
  validateResponseSchema,
  type ApplyStrategiesInput,
  type ConflictResolution,
  type PreviewDeletionResult,
  type PreviewSampleResult,
  type PreviewStartResult,
  type PreviewTablesResult,
  type PromoteReport,
  type PromoteStatus,
  type ResolveConflictInput,
  type ResolveConflictResult,
  type TableStrategyInput,
  type ValidateReport,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function startPreview(previewId: string): Promise<PreviewStartResult> {
  const parsed = previewStartRequestSchema.safeParse({ previewId });
  if (!parsed.success) {
    return { success: false, started: false, error: firstIssueMessage(parsed.error), warnings: [] };
  }
  const outcome = await callApi('/api/restore/preview', {
    method: 'POST',
    body: parsed.data,
    schema: previewStartResponseSchema,
  });
  return outcome.ok
    ? {
        success: true,
        started: outcome.value.started,
        message: outcome.value.message,
        warnings: outcome.value.warnings,
      }
    : { success: false, started: false, error: outcome.error, warnings: [] };
}

export async function getPreviewTables(previewId: string): Promise<PreviewTablesResult> {
  const outcome = await callApi(`/api/restore/preview/${encodeURIComponent(previewId)}/tables`, {
    schema: previewTablesResponseSchema,
  });
  return outcome.ok
    ? {
        success: true,
        previewId: outcome.value.previewId,
        tables: outcome.value.tables,
        failures: outcome.value.failures,
        warnings: outcome.value.warnings,
      }
    : {
        success: false,
        previewId,
        tables: [],
        failures: [],
        warnings: [],
        error: outcome.error,
      };
}

export async function getSampleRows(
  previewId: string,
  table: string,
  count = 10,
): Promise<PreviewSampleResult> {
  const outcome = await callApi(`/api/restore/preview/${encodeURIComponent(previewId)}/samples`, {
    schema: previewSampleResponseSchema,
    query: { table, limit: count },
  });
  return outcome.ok
    ? {
        success: true,
        table: outcome.value.table,
        columns: outcome.value.columns,
        rows: outcome.value.rows,
      }
    : { success: false, table, columns: [], rows: [], error: outcome.error };
}

export async function deletePreview(previewId: string): Promise<PreviewDeletionResult> {
  const outcome = await callApi(`/api/restore/preview/${encodeURIComponent(previewId)}`, {
    method: 'DELETE',
    schema: previewDeletionResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message }
    : { success: false, error: outcome.error };
}

export async function validatePromote(
  previewId: string,
  strategies: Readonly<Record<string, TableStrategyInput>>,
): Promise<ValidateReport> {
  const parsed = validateRequestSchema.safeParse({ strategies });
  if (!parsed.success) {
    return {
      ok: false,
      reportId: '',
      generatedAt: new Date().toISOString(),
      previewId,
      stagingSchema: '',
      tableReports: [],
      errors: [firstIssueMessage(parsed.error)],
      warnings: [],
      conflicts: [],
    };
  }
  const outcome = await callApi(`/api/restore/${encodeURIComponent(previewId)}/validate`, {
    method: 'POST',
    body: parsed.data,
    schema: validateResponseSchema,
  });
  if (outcome.ok) return outcome.value.report;
  return {
    ok: false,
    reportId: '',
    generatedAt: new Date().toISOString(),
    previewId,
    stagingSchema: '',
    tableReports: [],
    errors: [outcome.error],
    warnings: [],
    conflicts: [],
  };
}

export async function promotePreview(
  previewId: string,
  strategies: Readonly<Record<string, TableStrategyInput>>,
  confirmToken: string,
): Promise<PromoteReport> {
  const parsed = promoteRequestSchema.safeParse({ strategies, confirmToken });
  if (!parsed.success) {
    return {
      ok: false,
      previewId,
      reportId: confirmToken,
      stagingSchema: '',
      tableRecords: [],
      appliedTables: [],
      pendingTables: [],
      errors: [firstIssueMessage(parsed.error)],
      warnings: [],
    };
  }
  const outcome = await callApi(`/api/restore/${encodeURIComponent(previewId)}/promote`, {
    method: 'POST',
    body: parsed.data,
    schema: promoteResponseSchema,
  });
  if (outcome.ok) return outcome.value.report;
  return {
    ok: false,
    previewId,
    reportId: confirmToken,
    stagingSchema: '',
    tableRecords: [],
    appliedTables: [],
    pendingTables: [],
    errors: [outcome.error],
    warnings: [],
  };
}

export async function getPromoteStatus(previewId: string, reportId: string): Promise<PromoteStatus> {
  const outcome = await callApi(`/api/restore/${encodeURIComponent(previewId)}/status`, {
    schema: promoteStatusResponseSchema,
    query: { reportId },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.status;
}

export async function resolvePreviewConflict(
  input: ResolveConflictInput,
): Promise<ResolveConflictResult> {
  const parsed = resolveConflictRequestSchema.safeParse({
    table: input.table,
    keyValues: input.keyValues,
    resolution: input.resolution,
  });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/restore/${encodeURIComponent(input.previewId)}/resolve`, {
    method: 'POST',
    body: parsed.data,
    schema: resolveConflictResponseSchema,
  });
  return outcome.ok
    ? { success: true, message: outcome.value.message }
    : { success: false, error: outcome.error };
}

export type { ApplyStrategiesInput, ConflictResolution };
