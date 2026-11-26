import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type DashboardPageProps } from '@/components/patterns/page-types';
import { StatGrid } from '@/components/patterns/StatGrid';

/** Dashboard archetype: the system state, then the counts, then anything the page adds. */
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
