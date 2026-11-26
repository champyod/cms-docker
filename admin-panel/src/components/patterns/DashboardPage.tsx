import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type DashboardPageProps } from '@/components/patterns/page-types';
import { StatGrid } from '@/components/patterns/StatGrid';

/**
 * The dashboard archetype: state first, then the counts, then whatever the page adds.
 *
 * The order is the layout's, not the page's: the whole argument for a dashboard is that the reader
 * sees the system's health before its numbers.
 */
export function DashboardPage({
  state,
  totals,
  locale,
  children,
  ...slots
}: DashboardPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {state}
        {totals && totals.length > 0 && <StatGrid totals={totals} locale={locale} />}
        {children}
      </div>
    </PageSurface>
  );
}
