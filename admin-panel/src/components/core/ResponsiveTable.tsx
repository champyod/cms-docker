import React from 'react';

import { EmptyState } from '@/components/core/EmptyState';
import { MobileCard } from '@/components/core/MobileCard';
import { SortableHeader } from '@/components/core/SortableHeader';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/core/Table';
import { SHORTCUT_ROW_ATTRIBUTE } from '@/hooks/shortcut-rows';
import { ariaSortFor, type ListSortInput } from '@/lib/list-sorting';
import { cn } from '@/lib/utils';

// Why: one column definition drives both layouts, so callers stop
// hand-authoring desktop rows and mobile cards separately and the two
// views cannot drift apart.
export interface ResponsiveColumn<Row> {
  key: string;
  header: React.ReactNode;
  // Why optional: alignment and width are per-list presentation, so a column
  // carries its own head class instead of the core guessing an alignment.
  headerClassName?: string;
  // Why a key and not a callback: the table owns the header control, so a list
  // opts into sorting by naming the server-side field its column stands for.
  sortKey?: string;
  render: (row: Row) => React.ReactNode;
  mobileLabel?: string;
  hideOnMobile?: boolean;
  // Why: density lives on callers (e.g. `density:py-1` compact rows), so
  // columns carry their own cell class instead of the core imposing one.
  cellClassName?: string;
}

// Why: interaction props (onClick, onKeyDown, tabIndex, className) must reach
// both layouts so a migrated list stays clickable and focusable on every
// viewport. `data-shortcut-row` is the one exception — see mobileCardRowProps.
export type ResponsiveRowProps = React.HTMLAttributes<HTMLElement> & {
  [dataAttribute: `data-${string}`]: string | number | undefined;
};

export interface ResponsiveTableProps<Row> {
  columns: ResponsiveColumn<Row>[];
  rows: Row[];
  getRowKey: (row: Row, index: number) => React.Key;
  getRowProps?: (row: Row, index: number) => ResponsiveRowProps | undefined;
  emptyState?: React.ReactNode;
  renderRowActions?: (row: Row, index: number) => React.ReactNode;
  actionsHeader?: React.ReactNode;
  getRowClassName?: (row: Row, index: number) => string | undefined;
  outerClassName?: string;
  className?: string;
  sort?: ListSortInput;
  onSortChange?: (sort: ListSortInput) => void;
  /**
   * What the table holds; a list is read out before its first row. Topic 17 requires one on every list
   * table; the 16 tables that still lack one are counted in scripts/caption-baseline.json and
   * design:captions refuses to let that count rise.
   */
  caption?: string;
}

// Why one class string for both layouts: the mobile card and the desktop cell
// are the same action cluster, and hand-written twice they drift into a
// differently spaced row depending on the viewport.
const ROW_ACTIONS_CLASS = 'flex items-center justify-end gap-1';

/**
 * The one row height in the panel. Every list renders its rows through this constant, so a density
 * change moves every table at once; a list that retypes its own padding is how two tables end up
 * disagreeing about what a row is.
 *
 * WHY the class names and not a pixel value: comfortable and compact differ by the density token,
 * and Tailwind resolves `density:` against the same `html.density-compact` rule the token layer
 * writes, so the height follows the stored preference without JavaScript.
 */
export const ROW_HEIGHT_CLASS = 'h-10 density:h-8';

function labelFor<Row>(column: ResponsiveColumn<Row>): string {
  if (column.mobileLabel) return column.mobileLabel;
  return typeof column.header === 'string' ? column.header : column.key;
}

function visibleOnMobile<Row>(columns: ResponsiveColumn<Row>[]): ResponsiveColumn<Row>[] {
  return columns.filter((column) => !column.hideOnMobile);
}

// Why the marker is stripped here: the mobile cards render into the `md:hidden`
// container that Table always mounts, so a second `[data-shortcut-row]` would
// make j/k walk 2N elements for N records and let Enter activate an action the
// user cannot see. The desktop row is the record's traversable element; the
// card keeps its class name and click/keyboard handlers for pointer and touch.
// Why `data-row-id` is not stripped as well: nothing addresses a record by it
// twice, and React's key never reaches the DOM, so the desktop row is the only
// place a session restore can read a row's identity back out.
function mobileCardRowProps<Row>(
  getRowProps: ResponsiveTableProps<Row>['getRowProps'],
  row: Row,
  index: number,
): ResponsiveRowProps | undefined {
  const extraProps = getRowProps?.(row, index);
  if (!extraProps) return undefined;
  const interactionProps: ResponsiveRowProps = { ...extraProps };
  delete interactionProps[SHORTCUT_ROW_ATTRIBUTE];
  return interactionProps;
}

function renderMobileCards<Row>(props: ResponsiveTableProps<Row>): React.ReactNode {
  const { columns, rows, getRowKey, getRowClassName, getRowProps, renderRowActions } = props;
  const visible = visibleOnMobile(columns);
  return rows.map((row, index) => {
    const actions = renderRowActions?.(row, index);
    const extraProps = mobileCardRowProps(getRowProps, row, index);
    // Why: core-level null skip — a null/undefined column value means
    // "no data" (e.g. non-seeded group badge), so mobile omits the row
    // instead of rendering an empty label/value pair; desktop keeps the
    // empty cell to preserve column alignment.
    // Topic 23g (2026-12-01): a narrow row is one card with the name first and the facts after it, with no
    // labels. The first visible column is the row's identity in every list, so it leads; the rest follow on
    // one wrapping line. WHY no labels: the labels cost a line each, and the reader of a phone list is
    // scanning names, not learning the schema.
    const [identity, ...facts] = visible.flatMap((column) => {
      const value = column.render(row);
      if (value === null || value === undefined) return [];
      return [{ key: column.key, value }];
    });
    const cards = identity === undefined ? [] : (
      <>
        <div data-mobile-identity="" className="text-sm font-medium text-foreground">{identity.value}</div>
        {facts.length > 0 && (
          <div data-mobile-facts="" className="flex flex-wrap items-center gap-2 pt-1">
            {facts.map((fact) => <span key={fact.key} className="text-xs text-muted-foreground">{fact.value}</span>)}
          </div>
        )}
      </>
    );
    return (
      <MobileCard
        key={getRowKey(row, index)}
        {...extraProps}
        className={cn(getRowClassName?.(row, index), extraProps?.className)}
      >
        {cards}
        {actions ? <div className={cn(ROW_ACTIONS_CLASS, 'pt-2')}>{actions}</div> : null}
      </MobileCard>
    );
  });
}

function renderDesktopHeader<Row>(
  columns: ResponsiveColumn<Row>[],
  hasActions: boolean,
  actionsHeader: React.ReactNode,
  sort?: ListSortInput,
  onSortChange?: (sort: ListSortInput) => void,
): React.ReactNode {
  return (
    <TableHeader>
      <TableRow>
        {columns.map((column) => (
          <TableHead
            key={column.key}
            className={column.headerClassName}
            aria-sort={column.sortKey && onSortChange ? ariaSortFor(sort, column.sortKey) : undefined}
          >
            {column.sortKey && onSortChange ? (
              <SortableHeader
                label={labelFor(column)}
                sortKey={column.sortKey}
                sort={sort}
                onSortChange={onSortChange}
              />
            ) : (
              column.header
            )}
          </TableHead>
        ))}
        {hasActions ? <TableHead className="text-right">{actionsHeader ?? 'Actions'}</TableHead> : null}
      </TableRow>
    </TableHeader>
  );
}

function renderDesktopRows<Row>(props: ResponsiveTableProps<Row>): React.ReactNode {
  const { columns, rows, getRowKey, getRowClassName, getRowProps, renderRowActions } = props;
  const hasActions = typeof renderRowActions === 'function';
  return (
    <TableBody>
      {rows.map((row, index) => {
        const extraProps = getRowProps?.(row, index);
        return (
        <TableRow key={getRowKey(row, index)} {...extraProps} data-row-id={String(getRowKey(row, index))} className={cn(getRowClassName?.(row, index), extraProps?.className)}>
          {columns.map((column) => (
            <TableCell key={column.key} className={column.cellClassName}>{column.render(row)}</TableCell>
          ))}
          {hasActions ? (
            <TableCell className="text-right">
              <div className={ROW_ACTIONS_CLASS}>{renderRowActions?.(row, index)}</div>
            </TableCell>
          ) : null}
        </TableRow>
        );
      })}
    </TableBody>
  );
}

export function ResponsiveTable<Row>(props: ResponsiveTableProps<Row>): React.ReactElement {
  const { rows, columns, emptyState, renderRowActions, actionsHeader, outerClassName, className, sort, onSortChange, caption } = props;
  if (rows.length === 0) {
    // Topic 23a (2026-11-30): an empty block keeps its table. The header stays, so the reader sees what
    // a row will hold, and the emptiness is stated in the table's own first row rather than replacing
    // the whole block with a centred surface.
    const span = columns.length + (typeof renderRowActions === 'function' ? 1 : 0);
    return (
      <Table outerClassName={outerClassName} className={className} caption={caption}>
        {renderDesktopHeader(columns, typeof renderRowActions === 'function', actionsHeader, sort, onSortChange)}
        <TableBody>
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={span} className="px-3 py-8 text-center">
              {/* Topic 23a-copy (2026-12-01, E1): an empty row states the absence and nothing else, so the
                  fallback carries one sentence rather than a title and a description. */}
              {emptyState ?? <EmptyState title="No data available" />}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    );
  }
  // Why: delegate to Table's mobileCards switch instead of re-declaring
  // breakpoints, so a future breakpoint change stays in one place.
  return (
    <Table outerClassName={outerClassName} className={className} caption={caption} mobileCards={renderMobileCards(props)}>
      {renderDesktopHeader(columns, typeof renderRowActions === 'function', actionsHeader, sort, onSortChange)}
      {renderDesktopRows(props)}
    </Table>
  );
}
