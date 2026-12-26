import type { ZodType } from 'zod';

import {
  contestCountdownResponseSchema,
  contestDetailSummaryResponseSchema,
  contestEditResponseSchema,
  contestListResponseSchema,
  contestOverviewResponseSchema,
  contestParticipantsResponseSchema,
  contestRosterResponseSchema,
  contestSettingsResponseSchema,
  contestTasksResponseSchema,
} from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

export interface ContestListRowView {
  readonly id: number;
  readonly name: string;
  readonly is_active: boolean;
  readonly start: Date;
  readonly stop: Date;
  readonly timezone: string | null;
  readonly _count?: { readonly contest_tasks: number; readonly participations: number };
}

export interface ContestListPage {
  readonly contests: ContestListRowView[];
  readonly totalPages: number;
}

export interface ContestListQuery {
  readonly page?: number;
  readonly perPage?: number;
  readonly search?: string;
  readonly sort?: ListSortInput;
}

/** The contests list's SSR read; the API sends ISO instants and the table wants them as dates. */
export async function loadContestsPage(query: ContestListQuery = {}): Promise<ContestListPage> {
  const sort = listSortQuery(query.sort);
  const page = await serverApiRequest('/api/contests', {
    schema: contestListResponseSchema,
    query: {
      page: query.page ?? 1,
      perPage: query.perPage,
      search: query.search ?? '',
      sort: sort.sort,
      dir: sort.dir,
    },
  });
  return {
    contests: page.contests.map((row) => ({
      ...row,
      start: new Date(row.start),
      stop: new Date(row.stop),
    })),
    totalPages: page.totalPages,
  };
}

export async function loadContestOptions(): Promise<Array<{ id: number; name: string }>> {
  const page = await serverApiRequest('/api/contests', {
    schema: contestListResponseSchema,
    query: { page: 1, perPage: 100 },
  });
  return page.contests.map((row) => ({ id: row.id, name: row.name }));
}

async function readContestResource<T extends { success: true }>(
  contestId: number,
  resource: string,
  schema: ZodType<T>,
): Promise<Omit<T, 'success'> | null> {
  try {
    const body = await serverApiRequest(`/api/contests/${contestId}/${resource}`, { schema });
    const { success: _success, ...data } = body;
    return data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadContestSummary(contestId: number) {
  return readContestResource(contestId, 'summary', contestDetailSummaryResponseSchema);
}

export async function loadContestOverview(contestId: number) {
  return readContestResource(contestId, 'overview', contestOverviewResponseSchema);
}

export async function loadContestTasks(contestId: number) {
  return readContestResource(contestId, 'tasks', contestTasksResponseSchema);
}

export async function loadContestParticipants(contestId: number) {
  return readContestResource(contestId, 'participants', contestParticipantsResponseSchema);
}

export async function loadContestRoster(contestId: number) {
  return readContestResource(contestId, 'roster', contestRosterResponseSchema);
}

export async function loadContestSettings(contestId: number) {
  return readContestResource(contestId, 'settings', contestSettingsResponseSchema);
}

export async function loadContestCountdown(contestId: number) {
  return readContestResource(contestId, 'countdown', contestCountdownResponseSchema);
}

export async function loadContestEditData(contestId: number) {
  return readContestResource(contestId, 'edit', contestEditResponseSchema);
}
