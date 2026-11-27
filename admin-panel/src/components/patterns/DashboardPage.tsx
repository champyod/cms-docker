import type { ReactNode } from 'react';

import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type DashboardPageProps } from '@/components/patterns/page-types';
import { StatGrid } from '@/components/patterns/StatGrid';

/**
 * Dashboard archetype: one verdict, then the shape of the work, then reference totals, then change.
 *
 * Why the chart outranks the totals: a total says how much has accumulated and cannot change a
 * decision today. What is happening now can, so it is drawn at the size the page is read at.
 */
export function DashboardPage({
  state,
  chart,
  totals,
  locale,
  children,
  ...slots
}: DashboardPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {state}
        {chart}
        {totals && totals.length > 0 && <StatGrid totals={totals} locale={locale} />}
        {children}
      </div>
    </PageSurface>
  );
}
