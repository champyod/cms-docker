'use client';

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  columnFilteringFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';

import { Button } from '@/components/core/Button';
import { TableBody, TableCell, TableElement, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  TABLE_PER_PAGE_OPTIONS,
  paginationStateOf,
  queryWithPagination,
  queryWithSearch,
  queryWithSorting,
  sortingStateOf,
  type TableQuery,
} from '@/lib/table/tableQuery';

export const DATA_TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, datetime: sortFn_datetime },
  filterFns: { includesString: filterFn_includesString },
});

type DataTableFeatures = typeof DATA_TABLE_FEATURES;

export type DataTableColumn<TData extends RowData> = ColumnDef<DataTableFeatures, TData>;

export interface DataTableProps<TData extends RowData> {
  readonly data: readonly TData[];
  readonly columns: readonly DataTableColumn<TData>[];
  readonly query: TableQuery;
  readonly onQueryChange: (next: TableQuery) => void;
  /** Total rows the server holds; required for the page count in manual mode. */
  readonly rowCount?: number;
  /** When true, the server already paginated, sorted and filtered the rows. */
  readonly manual?: boolean;
  readonly loading?: boolean;
  readonly emptyMessage?: string;
  /** Accessible name of the table, read before its rows. */
  readonly ariaLabel: string;
  /** Row 17: every list table carries a caption naming what it holds. */
  readonly caption?: string;
  readonly getRowId?: (row: TData) => string;
  /** Interaction props for one desktop row: click to open, shortcuts, and the like. */
  readonly getRowProps?: (row: TData) => React.HTMLAttributes<HTMLTableRowElement>;
  /** Row 23g: the narrow-screen card for one row, identity first and facts after without labels. */
  readonly renderNarrowCard?: (row: TData) => ReactNode;
}

function perPageOptions(current: number): number[] {
  if (TABLE_PER_PAGE_OPTIONS.includes(current as (typeof TABLE_PER_PAGE_OPTIONS)[number])) {
    return [...TABLE_PER_PAGE_OPTIONS];
  }
  return [...TABLE_PER_PAGE_OPTIONS, current].sort((left, right) => left - right);
}

function ariaSort(sorted: false | 'asc' | 'desc'): 'ascending' | 'descending' | 'none' {
  if (sorted === 'asc') return 'ascending';
  if (sorted === 'desc') return 'descending';
  return 'none';
}

function SortIcon({ sorted }: { readonly sorted: false | 'asc' | 'desc' }): React.JSX.Element {
  if (sorted === 'asc') return <ArrowUp className="size-3.5" aria-hidden />;
  if (sorted === 'desc') return <ArrowDown className="size-3.5" aria-hidden />;
  return <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />;
}

/**
 * The reusable list table: URL-controlled page, size, search and sort over TanStack Table v9.
 *
 * Why manual mode exists: the panel's lists read a page from the API, so the server owns the row
 * slice and this component only renders it; a fully loaded list omits `manual` and lets the table
 * slice, sort and search its own rows. v9 is React Compiler native, so no `"use no memo"` leaf is needed.
 */
export function DataTable<TData extends RowData>({
  data,
  columns,
  query,
  onQueryChange,
  rowCount,
  manual = false,
  loading = false,
  emptyMessage = 'No rows found',
  ariaLabel,
  caption,
  getRowId,
  getRowProps,
  renderNarrowCard,
}: DataTableProps<TData>): React.JSX.Element {
  const rows = useMemo(() => [...data], [data]);
  const columnList = useMemo(() => [...columns], [columns]);
  const sorting = useMemo(() => sortingStateOf(query), [query]);
  const pagination = useMemo(() => paginationStateOf(query), [query]);

  const table = useTable({
    features: DATA_TABLE_FEATURES,
    columns: columnList,
    data: rows,
    getRowId: getRowId === undefined ? undefined : (row) => getRowId(row),
    state: { sorting, pagination, globalFilter: query.search },
    manualPagination: manual,
    manualSorting: manual,
    manualFiltering: manual,
    rowCount: manual ? rowCount : undefined,
    globalFilterFn: 'includesString',
    autoResetPageIndex: false,
    autoResetAll: false,
    enableMultiSort: false,
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      onQueryChange(queryWithSorting(query, next));
    },
    onPaginationChange: (updater) => {
      const next = typeof updater === 'function' ? updater(pagination) : updater;
      onQueryChange(queryWithPagination(query, next));
    },
    onGlobalFilterChange: (updater) => {
      const next = typeof updater === 'function' ? updater(query.search) : updater;
      onQueryChange(queryWithSearch(query, next === null || next === undefined ? '' : String(next)));
    },
  });

  const pageRows = table.getRowModel().rows;
  const pageCountValue = table.getPageCount();
  const pageCount = pageCountValue > 0 ? pageCountValue : Math.max(1, query.page);
  const isNextDisabled = pageCountValue === -1 ? rows.length !== query.perPage : query.page >= pageCount;
  const totalRows = manual ? (rowCount ?? rows.length) : table.getRowCount();

  return (
    <div data-slot="data-table" className="w-full overflow-hidden border border-border bg-card shadow-[var(--shadow-hard)]">
      {renderNarrowCard !== undefined && (
        <div className="flex flex-col gap-2 p-2 md:hidden">
          {pageRows.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              {loading ? 'Loading...' : emptyMessage}
            </p>
          ) : (
            pageRows.map((row) => (
              <div key={row.id}>{renderNarrowCard(row.original)}</div>
            ))
          )}
        </div>
      )}
      <div className={renderNarrowCard === undefined ? 'w-full overflow-x-auto' : 'hidden w-full overflow-x-auto md:block'}>
        <TableElement aria-label={ariaLabel} aria-busy={loading || undefined}>
          {caption !== undefined && (
            <caption className="caption-top px-3 py-2 text-left text-xs text-muted-foreground">{caption}</caption>
          )}
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const canSort = header.column.getCanSort();
                  return (
                    <TableHead key={header.id} aria-sort={canSort ? ariaSort(sorted) : undefined}>
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="focus-ring inline-flex items-center gap-2 rounded-none text-left font-medium outline-none hover:text-foreground"
                        >
                          <table.FlexRender header={header} />
                          <SortIcon sorted={sorted} />
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={Math.max(1, columnList.length)} className="py-10 text-center text-muted-foreground">
                  {loading ? 'Loading...' : emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => (
                <TableRow key={row.id} {...getRowProps?.(row.original)}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </TableElement>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground">
        <span>
          {totalRows} {totalRows === 1 ? 'row' : 'rows'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            <span>Rows per page</span>
            <select
              value={query.perPage}
              onChange={(event) => onQueryChange({ ...query, perPage: Number(event.target.value), page: 1 })}
              className="focus-ring min-h-8 rounded-none border border-input bg-card px-2 py-1 text-sm text-foreground outline-none coarse:min-h-11"
            >
              {perPageOptions(query.perPage).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="ghost"
            size="sm"
            disabled={query.page <= 1}
            onClick={() => onQueryChange({ ...query, page: query.page - 1 })}
          >
            Previous
          </Button>
          <span aria-live="polite">
            Page {query.page} of {pageCount}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={isNextDisabled}
            onClick={() => onQueryChange({ ...query, page: query.page + 1 })}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
