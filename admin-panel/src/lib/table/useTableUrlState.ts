'use client';

import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { parseTableQuery, serializeTableQuery, type TableQuery } from '@/lib/table/tableQuery';

const NO_FILTERS: readonly string[] = [];

export interface TableUrlState {
  readonly query: TableQuery;
  setQuery(next: TableQuery): void;
  /** Applies a patch and returns to page one unless the patch names the page itself. */
  updateQuery(patch: Partial<TableQuery>): void;
}

/**
 * Keeps one list's page, size, search, sort and filters in the URL, so a filtered view is
 * bookmarkable and survives the login redirect the auth coordinator builds with `?next=`.
 */
export function useTableUrlState(filterKeys: readonly string[] = NO_FILTERS): TableUrlState {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const query = useMemo(
    () => parseTableQuery(new URLSearchParams(searchParams.toString()), filterKeys),
    [filterKeys, searchParams],
  );

  const setQuery = useCallback(
    (next: TableQuery): void => {
      const serialized = serializeTableQuery(next, filterKeys);
      const href = serialized === '' ? pathname : `${pathname}?${serialized}`;
      router.replace(href, { scroll: false });
    },
    [filterKeys, pathname, router],
  );

  const updateQuery = useCallback(
    (patch: Partial<TableQuery>): void => {
      setQuery({ ...query, ...patch, page: patch.page ?? 1 });
    },
    [query, setQuery],
  );

  return { query, setQuery, updateQuery };
}
