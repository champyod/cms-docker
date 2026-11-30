import type { ReactNode } from 'react';

import { CountsTable } from '@/components/core/CountsTable';
import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type DashboardPageProps } from '@/components/patterns/page-types';

/**
 * Dashboard archetype: one verdict, then the shape of the work, then the counts, then change.
 *
 * Topic 16a (2026-11-29) replaced the stat tiles with the urgency-sorted counts table: the counts are
 * what the page read, so they are stated with their trend where one exists and a way into the detail;
 * the shape of the work stays the page's largest element.
 */
export function DashboardPage({
  state,
  chart,
  counts,
  countsTitle,
  locale,
  children,
  ...slots
}: DashboardPageProps): React.JSX.Element {
  void locale;
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {state}
        {chart}
        {counts && counts.length > 0 && countsTitle !== undefined && <CountsTable title={countsTitle} counts={counts} />}
        {children}
      </div>
    </PageSurface>
  );
}
