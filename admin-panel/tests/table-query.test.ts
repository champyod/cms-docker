import { describe, expect, it } from 'vitest';

import {
  EMPTY_TABLE_QUERY,
  paginationStateOf,
  parseTableQuery,
  queryWithPagination,
  queryWithSearch,
  queryWithSorting,
  serializeTableQuery,
  sortingStateOf,
  type TableQuery,
} from '@/lib/table/tableQuery';

describe('the table URL query', () => {
  it('reads the defaults from an empty URL', () => {
    expect(parseTableQuery(new URLSearchParams())).toEqual(EMPTY_TABLE_QUERY);
    expect(serializeTableQuery(EMPTY_TABLE_QUERY)).toBe('');
  });

  it('round-trips page, size, search, sort and the allow-listed filters', () => {
    const query: TableQuery = {
      page: 3,
      perPage: 50,
      search: 'ada',
      sort: 'name',
      order: 'desc',
      filters: { status: 'active', ignored: 'x' },
    };

    const params = new URLSearchParams(serializeTableQuery(query, ['status']));

    expect(params.get('page')).toBe('3');
    expect(params.get('perPage')).toBe('50');
    expect(params.get('search')).toBe('ada');
    expect(params.get('sort')).toBe('name');
    expect(params.get('order')).toBe('desc');
    expect(params.get('status')).toBe('active');
    expect(params.get('ignored')).toBeNull();
    expect(parseTableQuery(params, ['status'])).toEqual({
      page: 3,
      perPage: 50,
      search: 'ada',
      sort: 'name',
      order: 'desc',
      filters: { status: 'active' },
    });
  });

  it('drops malformed values instead of sending them to the API', () => {
    const query = parseTableQuery(
      new URLSearchParams(`page=-2&perPage=999&sort=bad%20id&search=${'x'.repeat(300)}&status=`),
      ['status'],
    );

    expect(query.page).toBe(1);
    expect(query.perPage).toBe(20);
    expect(query.sort).toBeNull();
    expect(query.search).toHaveLength(200);
    expect(query.filters).toEqual({});
  });

  it('maps between the URL query and the table state, resetting to page one on sort or search', () => {
    const query: TableQuery = { ...EMPTY_TABLE_QUERY, page: 4, search: 'ada', sort: 'age', order: 'desc' };

    expect(sortingStateOf(query)).toEqual([{ id: 'age', desc: true }]);
    expect(paginationStateOf(query)).toEqual({ pageIndex: 3, pageSize: 20 });
    expect(queryWithSorting(query, [{ id: 'name', desc: false }])).toMatchObject({
      sort: 'name',
      order: 'asc',
      page: 1,
    });
    expect(queryWithSorting(query, [])).toMatchObject({ sort: null, order: 'asc', page: 1 });
    expect(queryWithPagination(query, { pageIndex: 0, pageSize: 50 })).toMatchObject({ page: 1, perPage: 50 });
    expect(queryWithSearch(query, 'grace')).toMatchObject({ search: 'grace', page: 1 });
  });
});
