import type { ReactNode } from 'react';

import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type BoardPageProps } from '@/components/patterns/page-types';

/**
 * The board archetype: several kinds of record on one page, each in its own section.
 *
 * A board exists where collapsing the record kinds into one list would force a column that is only
 * meaningful for one of them. Each section therefore carries its own title and its own empty
 * meaning, so one empty section does not read as an empty page.
 */
export function BoardPage({
  sections,
  children,
  ...slots
}: BoardPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {sections.map((section, at) => (
          <section key={at} aria-label={typeof section.title === 'string' ? section.title : undefined}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-medium text-foreground">{section.title}</h3>
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{section.kind}</span>
            </div>
            <div className="border-[3px] border-[var(--ink)] bg-card">{section.rows}</div>
            <div className="mt-1 text-xs font-normal text-muted-foreground" data-section-empty={section.kind}>
              {section.empty}
            </div>
          </section>
        ))}
        {children && <div>{children as ReactNode}</div>}
      </div>
    </PageSurface>
  );
}
