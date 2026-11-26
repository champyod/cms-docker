import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type ListPageProps } from '@/components/patterns/page-types';

/** List archetype: the narrowing controls, the count, then the records or the stated empty. */
export function ListPage(props: ListPageProps): React.JSX.Element {
  const { controls, count, children, ...slots } = props;
  const hasControls = controls !== undefined && controls !== null;
  const hasCount = count !== undefined && count !== null;
  // A list that owns its own toolbar and empty never sets `isEmpty`, so its body always renders.
  const body = props.isEmpty === true ? props.emptyState : children;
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
        {body}
      </div>
    </PageSurface>
  );
}
