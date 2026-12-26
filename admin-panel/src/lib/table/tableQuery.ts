export const TABLE_PER_PAGE_OPTIONS = [10, 20, 30, 50, 100] as const;
export const TABLE_DEFAULT_PER_PAGE = 20;

const MAX_PER_PAGE = 200;
const MAX_TEXT_LENGTH = 200;
const MAX_SORT_LENGTH = 64;
const SORT_PATTERN = /^[A-Za-z0-9_.-]+$/;

export const TABLE_PARAM_PAGE = 'page';
export const TABLE_PARAM_PER_PAGE = 'perPage';
export const TABLE_PARAM_SEARCH = 'search';
export const TABLE_PARAM_SORT = 'sort';
export const TABLE_PARAM_ORDER = 'order';

export interface TableQuery {
  readonly page: number;
  readonly perPage: number;
  readonly search: string;
  readonly sort: string | null;
  readonly order: 'asc' | 'desc';
  readonly filters: Readonly<Record<string, string>>;
}

export const EMPTY_TABLE_QUERY: TableQuery = {
  page: 1,
  perPage: TABLE_DEFAULT_PER_PAGE,
  search: '',
  sort: null,
  order: 'asc',
  filters: {},
};

function boundedText(value: string | null): string {
  if (value === null) return '';
  return value.trim().slice(0, MAX_TEXT_LENGTH);
}

function parsePage(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function parsePerPage(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_PER_PAGE) return TABLE_DEFAULT_PER_PAGE;
  return parsed;
}

function parseSort(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.length > MAX_SORT_LENGTH || !SORT_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/**
 * Reads one table's query from a URL. Every key is optional and anything malformed falls back to
 * its default, so a hand-edited URL can never put the table into a page or sort the API did not offer.
 */
export function parseTableQuery(params: URLSearchParams, filterKeys: readonly string[] = []): TableQuery {
  const sort = parseSort(params.get(TABLE_PARAM_SORT));
  const filters: Record<string, string> = {};
  for (const key of filterKeys) {
    if (key === '' || key === TABLE_PARAM_SEARCH) continue;
    const value = boundedText(params.get(key));
    if (value !== '') filters[key] = value;
  }
  return {
    page: parsePage(params.get(TABLE_PARAM_PAGE)),
    perPage: parsePerPage(params.get(TABLE_PARAM_PER_PAGE)),
    search: boundedText(params.get(TABLE_PARAM_SEARCH)),
    sort,
    order: sort !== null && params.get(TABLE_PARAM_ORDER) === 'desc' ? 'desc' : 'asc',
    filters,
  };
}

/** Writes only the non-default keys, so a plain unfiltered view keeps a clean URL. */
export function serializeTableQuery(query: TableQuery, filterKeys: readonly string[] = []): string {
  const params = new URLSearchParams();
  if (query.page > 1) params.set(TABLE_PARAM_PAGE, String(query.page));
  if (query.perPage !== TABLE_DEFAULT_PER_PAGE) params.set(TABLE_PARAM_PER_PAGE, String(query.perPage));
  const search = boundedText(query.search);
  if (search !== '') params.set(TABLE_PARAM_SEARCH, search);
  const sort = parseSort(query.sort);
  if (sort !== null) {
    params.set(TABLE_PARAM_SORT, sort);
    if (query.order === 'desc') params.set(TABLE_PARAM_ORDER, 'desc');
  }
  for (const key of filterKeys) {
    if (key === '' || key === TABLE_PARAM_SEARCH) continue;
    const value = boundedText(query.filters[key] ?? '');
    if (value !== '') params.set(key, value);
  }
  return params.toString();
}

export function sortingStateOf(query: TableQuery): Array<{ id: string; desc: boolean }> {
  return query.sort === null ? [] : [{ id: query.sort, desc: query.order === 'desc' }];
}

export function paginationStateOf(query: TableQuery): { pageIndex: number; pageSize: number } {
  return { pageIndex: Math.max(0, query.page - 1), pageSize: query.perPage };
}

export function queryWithSorting(
  query: TableQuery,
  sorting: ReadonlyArray<{ id: string; desc: boolean }>,
): TableQuery {
  const active = sorting[0];
  return { ...query, sort: active?.id ?? null, order: active?.desc === true ? 'desc' : 'asc', page: 1 };
}

export function queryWithPagination(
  query: TableQuery,
  pagination: { pageIndex: number; pageSize: number },
): TableQuery {
  return { ...query, page: Math.max(1, pagination.pageIndex + 1), perPage: pagination.pageSize };
}

export function queryWithSearch(query: TableQuery, search: string): TableQuery {
  return { ...query, search, page: 1 };
}
