import {
  auditLogResponseSchema,
  submissionHistoryResponseSchema,
  type AuditLogResult,
  type SubmissionHistoryResult,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export async function loadSubmissionHistory(submissionId: number): Promise<SubmissionHistoryResult> {
  try {
    const body = await serverApiRequest(`/api/audit/submissions/${submissionId}`, {
      schema: submissionHistoryResponseSchema,
    });
    return { success: true, data: body.data };
  } catch (error) {
    if (error instanceof ServerApiError) return { success: false, error: error.message };
    throw error;
  }
}

export interface AuditLogQuery {
  readonly page?: number;
  readonly entity?: string;
  readonly verb?: string;
  readonly actorId?: string;
  readonly result?: string;
  readonly ip?: string;
  readonly showViews?: boolean;
  readonly search?: string;
  readonly fromDate?: string;
  readonly toDate?: string;
  readonly sort?: ListSortInput;
}

export async function loadAuditLog(query: AuditLogQuery = {}): Promise<AuditLogResult> {
  const sort = listSortQuery(query.sort);
  try {
    const body = await serverApiRequest('/api/audit', {
      schema: auditLogResponseSchema,
      query: {
        page: query.page ?? 1,
        entity: query.entity,
        verb: query.verb,
        actorId: query.actorId,
        result: query.result,
        ip: query.ip,
        views: query.showViews === true ? 'all' : undefined,
        search: query.search,
        fromDate: query.fromDate,
        toDate: query.toDate,
        sort: sort.sort,
        dir: sort.dir,
      },
    });
    return { success: true, data: body.data };
  } catch (error) {
    if (error instanceof ServerApiError) return { success: false, error: error.message };
    throw error;
  }
}
