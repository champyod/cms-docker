import { PageSurface } from '@/components/core/PageSurface';
import { PageBand } from '@/components/core/PageBand';

import { surfaceProps, type ListPageProps } from '@/components/patterns/page-types';

/**
 * List archetype: the page band owns the narrowing controls and the count, then the block.
 *
 * Topic 16 (2026-11-29): the page owns the query. The band sits above the block with the count at
 * its far end; a list block that drew its own filter row would take that ownership back.
 */
export function ListPage(props: ListPageProps): React.JSX.Element {
  const { controls, count, children, ...slots } = props;
  const hasControls = controls !== undefined && controls !== null;
  const hasCount = count !== undefined && count !== null;
  const body =
    props.listOwnsEmpty === true
      ? children
      : props.isEmpty === true
        ? props.emptyState
        : children;
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {(hasControls || hasCount) && (
          <PageBand
            aside={
              hasCount ? (
                // The count is announced when a filter narrows the set, so a narrowed view cannot
                // pass for the whole set. Topic 16 moved it to the band's far end, not away.
                <p className="text-xs tabular-nums text-muted-foreground" role="status">
                  {count}
                </p>
              ) : undefined
            }
          >
            {controls}
          </PageBand>
        )}
        {body}
      </div>
    </PageSurface>
  );
}
