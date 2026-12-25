import { contestListResponseSchema } from '@/lib/api/contracts';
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
