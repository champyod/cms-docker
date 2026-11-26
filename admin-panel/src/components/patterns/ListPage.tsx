import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type ListPageProps } from '@/components/patterns/page-types';

/**
 * The list archetype: the controls that narrow the list, the count, then the records.
 *
 * The order is fixed because the alternative is what the panel shipped before: a count in the
 * table footer, a filter in the page header and an empty state in a third place, so a reader could
 * not tell whether an empty table meant "no records" or "a filter matched nothing".
 *
 * The empty state replaces the records rather than joining them, and it is a required prop: a list
 * with no stated empty is a list a reader cannot tell apart from a broken one.
 */
export function ListPage({
  controls,
  count,
  emptyState,
  isEmpty = false,
  children,
  ...slots
}: ListPageProps): React.JSX.Element {
  const hasControls = controls !== undefined && controls !== null;
  const hasCount = count !== undefined && count !== null;
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-3">
        {(hasControls || hasCount) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">{controls}</div>
            {hasCount && (
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground" role="status">
                {count}
              </p>
            )}
          </div>
        )}
        {isEmpty ? emptyState : children}
      </div>
    </PageSurface>
  );
}
